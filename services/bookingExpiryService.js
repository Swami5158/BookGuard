const { eq, and, lt, inArray, sql } = require("drizzle-orm");
const { bookings, payments } = require("../db/schema");

async function expireStaleBookings(db) {
    return await db.transaction(async (tx) => {
        const now = new Date();

        const expiredBookings = await tx
            .update(bookings)
            .set({ status: "expired" })
            .where(
                and(
                    eq(bookings.status, "pending_payment"),
                    lt(bookings.expiresAt, sql`NOW()`)
                )
            )
            .returning({ id: bookings.id });

        if (expiredBookings.length === 0) {
            return 0;
        }

        const expiredIds = expiredBookings.map((b) => b.id);

        await tx
            .update(payments)
            .set({ status: "failed" })
            .where(
                and(
                    inArray(payments.bookingId, expiredIds),
                    eq(payments.status, "created")
                )
            );

        return expiredIds.length;

    });
}

module.exports = { expireStaleBookings };