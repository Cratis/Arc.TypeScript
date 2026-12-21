// Copyright (c) Cratis. All rights reserved.
// Licensed under the MIT license. See LICENSE file in the project root for full license information.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { TLSSocket } from 'node:tls';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Request as ExpressRequest, Response as ExpressResponse, NextFunction, RequestHandler } from 'express';
import { attachNodeWebSockets, mergeVary, nodeRequestTransport, serverOf, shutdownArcHost } from '@cratis/arc.core/hosting';
import type { ArcApplication, ArcServer, NativeRequestContext, ServiceRegistry } from '@cratis/arc.core';

const origin = 'http://arc.invalid';
/** Return ordinary Express middleware; injectWebSocket() separately bridges listener upgrades. */
export function cratisArc(application: ArcServer | ArcApplication,
    native?: (request: ExpressRequest) => NativeRequestContext | Promise<NativeRequestContext>): RequestHandler & {
        injectWebSocket(host: HttpServer, upgradeNative?: (request: IncomingMessage) => NativeRequestContext | Promise<NativeRequestContext>): () => Promise<void>;
        close(host: HttpServer): Promise<void>;
        shutdown(host: HttpServer, registry?: ServiceRegistry): Promise<void>;
    } {
    const server = serverOf(application);
    const middleware = async (request: ExpressRequest, response: ExpressResponse, next: NextFunction) => {
        const rawPath = request.originalUrl.split('?')[0] ?? '';
        if (!server.endpoints.has(rawPath)) return next();
        let url: URL;
        try { url = new URL(request.originalUrl, origin); }
        catch { return next(); }
        if (url.origin !== origin || url.pathname !== rawPath) return next();
        const controller = new AbortController();
        const abort = () => controller.abort();
        const onClose = () => { if (!response.writableEnded) abort(); };
        request.on('aborted', abort);
        response.on('close', onClose);
        try {
            const body = request.method === 'POST' || request.method === 'QUERY' ? Readable.toWeb(request) as ReadableStream<Uint8Array> : undefined;
            const init: RequestInit & { duplex?: 'half' } = { method: request.method, headers: new Headers(request.headers as Record<string, string>), body, signal: controller.signal };
            if (body) init.duplex = 'half';
            const transport = { rawHeaders: request.rawHeaders,
                secure: request.socket instanceof TLSSocket && request.socket.encrypted === true };
            const result = await server.handle(new Request(url, init), async () => {
                const verified = await native?.(request);
                return { ...nodeRequestTransport(request, request.originalUrl), ...verified, remoteAddress: verified?.remoteAddress ?? request.socket.remoteAddress,
                    secure: verified?.secure ?? transport.secure };
            }, transport);
            if (!result) return next();
            const localization = server.options.localization;
            response.status(result.status);
            result.headers.forEach((value, key) => {
                if (key === 'set-cookie') {
                    const existing = response.getHeader('set-cookie');
                    response.setHeader(key, [...(Array.isArray(existing) ? existing : typeof existing === 'string' ? [existing] : []), ...result.headers.getSetCookie()]);
                } else if (localization && key === 'vary') {
                    response.setHeader(key, mergeVary(String(response.getHeader(key) ?? ''), value));
                } else response.setHeader(key, value);
            });
            if (result.headers.get('content-type')?.startsWith('text/event-stream')) {
                if (!result.body) throw new Error('Observable query stream has no response body');
                await pipeline(Readable.fromWeb(result.body as unknown as NodeReadableStream), response);
            } else response.end(Buffer.from(await result.arrayBuffer()));
        } catch (error) { if (!controller.signal.aborted) next(error); }
        finally {
            request.off('aborted', abort);
            response.off('close', onClose);
        }
    };
    const socketDisposers = new Map<HttpServer, () => Promise<void>>();
    const closeHost = async (host: HttpServer): Promise<void> => {
        try { await socketDisposers.get(host)?.(); }
        finally {
            socketDisposers.delete(host);
            const closed = new Promise<void>((resolve, reject) => host.close(error => error ? reject(error) : resolve()));
            // SSE responses keep close() pending until their clients disconnect.
            host.closeAllConnections();
            await closed;
        }
    };
    return Object.assign(middleware, {
        injectWebSocket: (host: HttpServer, upgradeNative?: (request: IncomingMessage) => NativeRequestContext | Promise<NativeRequestContext>) => {
            if (socketDisposers.has(host)) throw new Error('Express observable WebSockets are already injected');
            const dispose = attachNodeWebSockets(host, server, upgradeNative);
            socketDisposers.set(host, dispose);
            return async () => { socketDisposers.delete(host); await dispose(); };
        },
        close: closeHost,
        shutdown: (host: HttpServer, registry?: ServiceRegistry) => shutdownArcHost(server, () => closeHost(host), registry)
    });
}
