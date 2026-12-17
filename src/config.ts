export interface ApiKeyConfig {
    limit: number;
    windowSec: number;
}

export const IP_LIMIT = 20;

export const config: { apiKeys: Record<string, ApiKeyConfig>} = {
    apiKeys : {
        "key-abc" : { limit : 100, windowSec: 60},
        "key-xyz" : { limit : 10, windowSec : 60 }, // Stricter limit for testing
    },
};