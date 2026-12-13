// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { FetchArcApplication } from './FetchArcApplication.js';
import type { ArcBuilderOptions } from './configuration/ArcBuilderOptions.js';
import { configurationEnvironment, loadConfiguration } from './configuration/loadConfiguration.js';
import { NodeArcApplicationBuilder } from './NodeArcApplicationBuilder.js';
import { runArc } from './http/runArc.js';
import type { ArcNodeRunOptions } from './http/ArcNodeRunOptions.js';
import { shutdownArcHost } from './http/shutdownArcHost.js';

/** A built Arc server with optional ownership of a standalone Node listener. */
export class ArcApplication extends FetchArcApplication {
    /** Begin registering artifacts and services for an Arc application. */
    static createBuilder(options: ArcBuilderOptions = {}): NodeArcApplicationBuilder {
        const { configuration, ...code } = options;
        const settings = configuration === false ? {} : loadConfiguration(configuration?.file, configuration?.env, code.logger);
        const environment = configurationEnvironment(configuration === false ? process.env : configuration?.env ?? process.env);
        return new NodeArcApplicationBuilder({ ...settings.Cratis?.Arc, ...code,
            environmentName: code.environmentName ?? environment ?? 'Production',
            introspection: {
                enabled: code.introspection?.enabled ?? settings.Cratis?.Arc?.introspection?.enabled,
                requireAuthentication: code.introspection?.requireAuthentication ?? settings.Cratis?.Arc?.introspection?.requireAuthentication,
                roles: code.introspection?.roles ?? settings.Cratis?.Arc?.introspection?.roles
            },
            exposeExceptionDetails: code.exposeExceptionDetails ?? settings.Cratis?.Arc?.exposeExceptionDetails ??
                environment?.toLowerCase() === 'development',
            correlationId: { ...settings.Cratis?.Arc?.correlationId, ...code.correlationId },
            tenancy: settings.Cratis?.Arc?.tenancy || code.tenancy
                ? { ...settings.Cratis?.Arc?.tenancy, ...code.tenancy } : undefined,
            generatedApis: { ...settings.Cratis?.Arc?.generatedApis, ...code.generatedApis },
            query: { ...settings.Cratis?.Arc?.query, ...code.query },
            switching: { ...settings.Cratis?.Arc?.switching, ...code.switching },
            forwardedIdentity: settings.Cratis?.Arc?.forwardedIdentity || code.forwardedIdentity
                ? { ...settings.Cratis?.Arc?.forwardedIdentity, ...code.forwardedIdentity,
                    // The nested sections merge key by key too, so code can add a nonce store or bearer verifier to bound keys.
                    ...settings.Cratis?.Arc?.forwardedIdentity?.clientCertificate || code.forwardedIdentity?.clientCertificate
                        ? { clientCertificate: { ...settings.Cratis?.Arc?.forwardedIdentity?.clientCertificate, ...code.forwardedIdentity?.clientCertificate } }
                        : {},
                    ...settings.Cratis?.Arc?.forwardedIdentity?.v2 || code.forwardedIdentity?.v2
                        ? { v2: { ...settings.Cratis?.Arc?.forwardedIdentity?.v2, ...code.forwardedIdentity?.v2 } } : {} } : undefined,
            onBehalfOf: settings.Cratis?.Arc?.onBehalfOf || code.onBehalfOf
                ? { ...settings.Cratis?.Arc?.onBehalfOf, ...code.onBehalfOf } : undefined,
            hosting: { ...settings.Cratis?.Arc?.hosting, ...code.hosting } }, settings);
    }
    #listener?: { server: HttpServer | HttpsServer; close(): Promise<void> };
    #disposed = false;
    #onStopped?: (error?: unknown) => void;
    /** Start listening without waiting for the application's lifetime to end. */
    async start(options?: ArcNodeRunOptions): Promise<void> {
        if (this.#disposed) throw new Error('Arc application is disposed');
        if (this.#listener) throw new Error('Arc application is already running');
        const configuredUrl = this.server.options.hosting?.applicationUrl;
        let listenerOptions = options;
        if (configuredUrl !== undefined) {
            let address: URL;
            try { address = new URL(configuredUrl); }
            catch { throw new Error('Invalid Arc application URL'); }
            if (address.protocol !== 'http:' || address.pathname !== '/' || address.search || address.hash || address.username ||
                address.password) throw new Error('Invalid Arc application URL');
            listenerOptions = { ...options, host: options?.host ?? (address.hostname === '+' ? '0.0.0.0' : address.hostname),
                port: options?.port ?? Number(address.port || 80) };
        }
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
        const failure = failures.length === 1 ? failures[0] : failures.length ?
            new AggregateError(failures, 'Arc application shutdown failed') : undefined;
        this.#onStopped?.(failure);
        if (failure) throw failure;
    }
    /** Dispose the application, whether or not it started a listener. */
    override async dispose(): Promise<void> { await this.stop(); }
}
