export class CarApiConfigurationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CarApiConfigurationError";
    }
}

export function normalizeCarApiUrl(value: string): string {
    const trimmed = value.trim().replace(/\/+$/, "");

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new CarApiConfigurationError(
            "CAR_API_URL must be a valid http(s) URL"
        );
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new CarApiConfigurationError(
            "CAR_API_URL must use http or https"
        );
    }

    return trimmed;
}

export function resolveCarApiUrl(input: {
    configuredUrl?: string;
    nodeEnv?: string;
} = {}): string {
    const configuredUrl = input.configuredUrl ?? process.env.CAR_API_URL;
    const nodeEnv = input.nodeEnv ?? process.env.NODE_ENV;

    if (configuredUrl?.trim()) {
        return normalizeCarApiUrl(configuredUrl);
    }

    if (nodeEnv === "production") {
        throw new CarApiConfigurationError(
            "CAR_API_URL is required in production before searching cars"
        );
    }

    return "http://localhost:3002";
}
