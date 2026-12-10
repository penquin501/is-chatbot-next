export async function runProfileExtractionWithRetry<T>(params: {
    attempt: (isRetry: boolean) => Promise<T>;
    fallback: () => T;
}): Promise<T> {
    try {
        return await params.attempt(false);
    } catch {
        try {
            return await params.attempt(true);
        } catch {
            return params.fallback();
        }
    }
}
