const {
  pgTable,
  integer,
  serial,
  text,
  timestamp,
  customType,
  pgEnum,
} = require("drizzle-orm/pg-core");

const paymentStatus = pgEnum("payment_status", [
  "created",
  "authorized",
  "captured",
  "failed",
  "refunded",
]);

const bookingStatus = pgEnum("booking_status", [
    "pending_payment",
    "confirmed",
    "expired",
    "cancelled",
]);

const dateRange = customType({
    dataType() {
        return "daterange";
    },
    // Accepts a string like "[2026-12-20,2026-12-22]" (inclusive whole days)
    toDriver(value) {
        return value;
    },
    fromDriver(value) {
        return value;
    },
});

const bookings = pgTable("bookings", {
    id: serial("id")
        .primaryKey(),
    
    listingId: text("listing_id")
        .notNull(),
    
    userId: text("user_id")
        .notNull(),
    
    stayRange: dateRange("stay_range")
        .notNull(),
    
    status: bookingStatus("status")
        .notNull()
        .default("pending_payment"),
    
    createdAt: timestamp("created_at", {
        withTimezone: true,
    })
    .defaultNow()
    .notNull(),
    
    expiresAt: timestamp("expires_at", {
        withTimezone: true,
    })
    .notNull(),
});

const payments = pgTable("payments", {
  id: serial("id").primaryKey(),

  bookingId: integer("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "restrict" }),
  razorpayOrderId: text("razorpay_order_id").unique(),
  razorpayPaymentId: text("razorpay_payment_id").unique(),
  status: paymentStatus("status").notNull().default("created"),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull().default("INR"),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

module.exports = {
  bookingStatus,
  paymentStatus,
  bookings,
  payments,
};