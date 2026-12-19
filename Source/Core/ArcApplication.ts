// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { FetchArcApplication } from './FetchArcApplication.js';
import type { ArcBuilderOptions } from './configuration/ArcBuilderOptions.js';
import { configurationEnvironment, loadConfiguration, type CratisConfiguration } from './configuration/loadConfiguration.js';
import type { ArcOptions } from './ArcOptions.js';
import { NodeArcApplicationBuilder } from './NodeArcApplicationBuilder.js';
import { runArc } from './http/runArc.js';
import type { ArcNodeRunOptions } from './http/ArcNodeRunOptions.js';
import { shutdownArcHost } from './http/shutdownArcHost.js';

type ArcSettings = NonNullable<NonNullable<CratisConfiguration['Cratis']>['Arc']>;
type CodeOptions = Omit<ArcBuilderOptions, 'configuration'>;

/** Merge a configured section with code key by key, leaving it absent when neither side sets it. */
function mergeSection<A extends object, B extends object>(configured: A | undefined, code: B | undefined): (A & B) | undefined {
    return configured || code ? { ...configured, ...code } as A & B : undefined;
}

function mergeIntrospection(configured: ArcSettings['introspection'], code: CodeOptions['introspection']) {
    return {
        enabled: code?.enabled ?? configured?.enabled,
        requireAuthentication: code?.requireAuthentication ?? configured?.requireAuthentication,
        roles: code?.roles ?? configured?.roles
    };
}

function mergeForwardedIdentity(configured: ArcSettings['forwardedIdentity'], code: CodeOptions['forwardedIdentity']) {
    if (!configured && !code) return undefined;
    // The nested sections merge key by key too, so code can add a nonce store or bearer verifier to bound keys.
    // They are read after the top-level spread, as before.
    return { ...configured, ...code,
        ...configured?.clientCertificate || code?.clientCertificate
            ? { clientCertificate: { ...configured?.clientCertificate, ...code?.clientCertificate } } : {},
        ...configured?.v2 || code?.v2 ? { v2: { ...configured?.v2, ...code?.v2 } } : {} };
}

function exposeExceptionDetails(configured: ArcSettings | undefined, code: CodeOptions, environment: string | undefined): boolean {
    return code.exposeExceptionDetails ?? configured?.exposeExceptionDetails ?? environment?.toLowerCase() === 'development';
}

/** Code options win over configured settings; sections merge key by key. */
function mergeArcOptions(configured: ArcSettings | undefined, code: CodeOptions, environment: string | undefined): ArcOptions {
    return { ...configured, ...code,
        environmentName: code.environmentName ?? environment ?? 'Production',
        introspection: mergeIntrospection(configured?.introspection, code.introspection),
        exposeExceptionDetails: exposeExceptionDetails(configured, code, environment),
        correlationId: { ...configured?.correlationId, ...code.correlationId },
        tenancy: mergeSection(configured?.tenancy, code.tenancy),
        generatedApis: { ...configured?.generatedApis, ...code.generatedApis },
        query: { ...configured?.query, ...code.query },
        switching: { ...configured?.switching, ...code.switching },
        forwardedIdentity: mergeForwardedIdentity(configured?.forwardedIdentity, code.forwardedIdentity),
        onBehalfOf: mergeSection(configured?.onBehalfOf, code.onBehalfOf),
        hosting: { ...configured?.hosting, ...code.hosting } };
}

function parseApplicationUrl(configuredUrl: string): URL {
    try { return new URL(configuredUrl); }
    catch { throw new Error('Invalid Arc application URL'); }
}

/** Only a plain http root without query, fragment or credentials can be listened on. */
function isPlainHttpRoot(address: URL): boolean {
    const root = address.protocol === 'http:' && address.pathname === '/';
    return root && !address.search && !address.hash && !address.username && !address.password;
}

function listenerAddress(configuredUrl: string): URL {
    const address = parseApplicationUrl(configuredUrl);
    if (!isPlainHttpRoot(address)) throw new Error('Invalid Arc application URL');
    return address;
}

function listenerOptionsFor(configuredUrl: string | undefined, options: ArcNodeRunOptions | undefined): ArcNodeRunOptions | undefined {
    if (configuredUrl === undefined) return options;
    const address = listenerAddress(configuredUrl);
    return { ...options, host: options?.host ?? (address.hostname === '+' ? '0.0.0.0' : address.hostname),
        port: options?.port ?? Number(address.port || 80) };
}

function shutdownFailure(failures: unknown[]): unknown {
    if (failures.length === 1) return failures[0];
    return failures.length ? new AggregateError(failures, 'Arc application shutdown failed') : undefined;
}

/** A built Arc server with optional ownership of a standalone Node listener. */
export class ArcApplication extends FetchArcApplication {
    /** Begin registering artifacts and services for an Arc application. */
    static createBuilder(options: ArcBuilderOptions = {}): NodeArcApplicationBuilder {
        const { configuration, ...code } = options;
        const settings = configuration === false ? {} : loadConfiguration(configuration?.file, configuration?.env, code.logger);
        const environment = configurationEnvironment(configuration === false ? process.env : configuration?.env ?? process.env);
        return new NodeArcApplicationBuilder(mergeArcOptions(settings.Cratis?.Arc, code, environment), settings);
    }
    #listener?: { server: HttpServer | HttpsServer; close(): Promise<void> };
    #disposed = false;
    #onStopped?: (error?: unknown) => void;
    /** Start listening without waiting for the application's lifetime to end. */
    async start(options?: ArcNodeRunOptions): Promise<void> {
        if (this.#disposed) throw new Error('Arc application is disposed');
        if (this.#listener) throw new Error('Arc application is already running');
        const listenerOptions = listenerOptionsFor(this.server.options.hosting?.applicationUrl, options);
        const listener = await runArc(this.server, listenerOptions);
        if (this.#disposed) {
            await listener.close();
            throw new Error('Arc application is disposed');
        }
        this.#listener = listener;
    }
    /** Run until stopped or signaled, then gracefully close the listener and application. */
    async run(options?: ArcNodeRunOptions): Promise<void> {
        await this.start(options);
        await new Promise<void>((resolve, reject) => {
            const stopped = (error?: unknown) => error ? reject(error) : resolve();
            const shutdown = () => { void this.stop().catch(reject); };
            this.#onStopped = stopped;
            process.once('SIGINT', shutdown);
            process.once('SIGTERM', shutdown);
            const release = () => {
                process.removeListener('SIGINT', shutdown);
                process.removeListener('SIGTERM', shutdown);
                this.#onStopped = undefined;
            };
            // Keep signal listeners only while run() owns the application lifecycle.
            const complete = this.#onStopped;
            this.#onStopped = error => { release(); complete?.(error); };
        });
    }
    /** Gracefully stop the listener and dispose application-owned services. */
    async stop(): Promise<void> {
        if (this.#disposed) return;
        this.#disposed = true;
        const listener = this.#listener;
        this.#listener = undefined;
        if (this.server.ownsServices && this.server.services.hasShutdownParticipants) {
            try { await shutdownArcHost(this.server, () => listener?.close() ?? Promise.resolve());
                this.#onStopped?.();
            } catch (error) { this.#onStopped?.(error); throw error; }
            return;
        }
        // Without participants, keep the original listener-first shutdown.
        const failures: unknown[] = [];
        try { await listener?.close(); } catch (error) { failures.push(error); }
        try { await this.server.dispose(); } catch (error) { failures.push(error); }
        const failure = shutdownFailure(failures);
        this.#onStopped?.(failure);
        if (failure) throw failure;
    }
    /** Dispose the application, whether or not it started a listener. */
    override async dispose(): Promise<void> { await this.stop(); }
}
