import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const globalRole = pgEnum("global_role", ["user", "admin"]);
export const eventRole = pgEnum("event_role", ["owner", "collaborator"]);
export const itemType = pgEnum("item_type", ["task", "buy"]);
export const itemMode = pgEnum("item_mode", ["single", "per_person", "quantity"]);
export const claimStatus = pgEnum("claim_status", ["todo", "done"]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  // What friends see ("Misha"). Asked on first login; the email stays private to the account.
  displayName: text("display_name"),
  passwordHash: text("password_hash").notNull(),
  role: globalRole("role").notNull().default("user"),
  // Telegram notifications: chat id once linked; a short-lived hashed token while linking.
  telegramChatId: text("telegram_chat_id"),
  telegramLinkHash: text("telegram_link_hash"),
  telegramLinkExpires: timestamp("telegram_link_expires", { withTimezone: true }),
  // Password reset: one-time code (only its hash is stored), delivered over Telegram.
  passwordResetHash: text("password_reset_hash"),
  passwordResetExpires: timestamp("password_reset_expires", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  // sha256 of the cookie token; the raw token is never stored
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  date: timestamp("date", { withTimezone: true }),
  location: text("location"),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  inviteToken: text("invite_token").notNull().unique(),
  inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }).notNull(),
  inviteMaxMembers: integer("invite_max_members").notNull().default(8),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable(
  "memberships",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    role: eventRole("role").notNull(),
    // Each member's icon in this event; unique per event (see the index).
    icon: text("icon"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.eventId] }), uniqueIndex("memberships_event_icon_uq").on(t.eventId, t.icon)],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    type: itemType("type").notNull().default("task"),
    mode: itemMode("mode").notNull().default("single"),
    quantityTotal: integer("quantity_total"),
    notes: text("notes"),
    costCents: integer("cost_cents"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("items_event_idx").on(t.eventId)],
);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    status: claimStatus("status").notNull().default("todo"),
  },
  (t) => [index("claims_item_idx").on(t.itemId), index("claims_user_idx").on(t.userId)],
);

// Append-only. Written in the same transaction as every change.
export const activity = pgTable(
  "activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    // Set to true when notifications for this row were handled (sent or not needed). Claimed atomically.
    notified: boolean("notified").notNull().default(false),
  },
  (t) => [index("activity_event_idx").on(t.eventId, t.at)],
);

// Who has the event page open right now: one row per (event, user), refreshed by the page's 5 s check.
export const presence = pgTable(
  "presence",
  {
    eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);
