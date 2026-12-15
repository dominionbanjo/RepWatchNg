-- Initial scaffold migration: enable PostGIS. No domain tables yet (Stage 2 owns the ERD).
CREATE EXTENSION IF NOT EXISTS postgis;
