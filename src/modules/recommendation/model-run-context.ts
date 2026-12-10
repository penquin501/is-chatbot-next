import { AsyncLocalStorage } from "node:async_hooks";

export type ModelRunContext = {
    sessionId: string;
    experimentId: string | null;
};

const storage = new AsyncLocalStorage<ModelRunContext>();

export function enterModelRunContext(params: {
    sessionId: string;
    experimentId?: string | null;
}): void {
    storage.enterWith({
        sessionId: params.sessionId,
        experimentId:
            params.experimentId ??
            process.env.MODEL_RUN_EXPERIMENT_ID?.trim() ??
            null,
    });
}

export function getModelRunContext(): ModelRunContext | null {
    return storage.getStore() ?? null;
}
