package com.sluice.api.webhook.crypto;

/**
 * A key provider or cryptographic operation needed to protect stored data was unavailable.
 * <p>
 * Deliberately carries no cause and no payload detail: provider and serialization exceptions can embed key
 * identifiers or message content, and this type is mapped to a 503 whose log line records only its class.
 */
public class CryptoUnavailableException extends RuntimeException {
    public CryptoUnavailableException(String message) {
        super(message);
    }
}
