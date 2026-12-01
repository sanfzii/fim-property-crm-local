-- Jalankan sekali melalui pgAdmin4 sebagai superuser PostgreSQL.
-- Ganti password contoh sebelum memakai database di luar development lokal.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fim_runtime') THEN
    CREATE ROLE fim_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fim_admin') THEN
    CREATE ROLE fim_admin LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
END
$$;

GRANT authenticated TO fim_runtime;
GRANT service_role TO fim_admin;
ALTER ROLE fim_admin BYPASSRLS;

-- PostgreSQL 15+ dapat mencabut CREATE dari schema public secara default.
-- fim_admin membuat tabel/migrasi; fim_runtime hanya membaca dan menjalankan runtime.
GRANT USAGE, CREATE ON SCHEMA public TO fim_admin;
GRANT USAGE ON SCHEMA public TO fim_runtime;

DO $$
BEGIN
  EXECUTE format('GRANT CREATE ON DATABASE %I TO fim_admin', current_database());
END
$$;
