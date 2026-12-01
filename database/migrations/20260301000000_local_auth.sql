BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    email VARCHAR(150) NOT NULL,
    encrypted_password TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    banned_until TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_auth_users PRIMARY KEY (id),
    CONSTRAINT uq_auth_users_email UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS auth.sessions (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_auth_sessions PRIMARY KEY (id),
    CONSTRAINT fk_auth_sessions_user
        FOREIGN KEY (user_id) REFERENCES auth.users(id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT uq_auth_sessions_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth.sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_active_expiry
    ON auth.sessions(token_hash, expires_at)
    WHERE revoked_at IS NULL;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    raw_user_id TEXT;
BEGIN
    raw_user_id := current_setting('request.jwt.claim.sub', true);
    IF raw_user_id IS NULL OR raw_user_id = '' THEN
        RETURN NULL;
    END IF;
    BEGIN
        RETURN raw_user_id::UUID;
    EXCEPTION WHEN invalid_text_representation THEN
        RETURN NULL;
    END;
END;
$$;

GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
GRANT SELECT (id, email, encrypted_password, is_active, banned_until, created_at, updated_at)
    ON auth.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.sessions TO authenticated;
GRANT ALL ON auth.users, auth.sessions TO service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, service_role;

COMMIT;
