CREATE TABLE exchanges (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  organizer TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE participants (
  exchange_id TEXT NOT NULL REFERENCES exchanges(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  recipient_id TEXT NOT NULL,
  viewer TEXT,
  PRIMARY KEY (exchange_id, id),
  UNIQUE (exchange_id, recipient_id),
  UNIQUE (exchange_id, viewer),
  CHECK (id != recipient_id)
);
