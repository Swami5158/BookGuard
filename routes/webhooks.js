const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const { handlePaymentCaptured, handlePaymentFailed, handleRefundProcessed } = require("../services/razorpayWebhookService.js");

function verifyWebhookSignature(rawBody, signatureHeader, webhookSecret) {
  if (
    typeof signatureHeader !== "string" ||
    !signatureHeader || 
    !webhookSecret
  ) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const actualBuf = Buffer.from(signatureHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  return (
    actualBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(actualBuf, expectedBuf)
  );
}

router.post("/razorpay", express.raw({ type: "application/json" }),
    async (req, res) => {
        const signature = req.get("x-razorpay-signature");

        const isValid = verifyWebhookSignature(
            req.body,
            signature,
            process.env.RAZORPAY_WEBHOOK_SECRET,
        );

        if (!isValid) {
            return res.status(400).json({ error: "Invalid webhook signature" });
        }

        const eventPayload = JSON.parse(req.body.toString("utf8"));
        const event = eventPayload.event;
        const paymentEntity = eventPayload?.payload?.payment?.entity;
        const refundEntity = eventPayload?.payload?.refund?.entity;

        try {
            if (event === "payment.captured" && paymentEntity) {
                await handlePaymentCaptured(paymentEntity);
            } else if (event === "payment.failed" && paymentEntity) {
                await handlePaymentFailed(paymentEntity);
            } else if (event === "refund.processed" && refundEntity) {
                await handleRefundProcessed(refundEntity);
            }

            return res.status(200).json({ received: true });
        } catch (err) {
            console.error("Webhook processing error:", err);
            // Returning 500 tells Razorpay to retry delivery
            return res.status(500).json({ error: "Webhook processing failed" });
        }
    }
);

module.exports = router;