SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
UPDATE deployments SET json = json - 'displayName' WHERE json ->> 'seed' = 'calendar' AND json ->> 'displayName' = 'Calendar';
DROP INDEX deployments_resource_search_gin;
CREATE INDEX deployments_resource_search_gin ON deployments USING gin (to_tsvector('simple', coalesce(json->>'displayName', json->>'name', '') || ' ' || coalesce(json->>'name', '') || ' ' || coalesce(json->>'seed', '')));
