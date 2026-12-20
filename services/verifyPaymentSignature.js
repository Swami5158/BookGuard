const crypto = require("node:crypto");

function verifyPaymentSignature({
  orderId,
  razorpayPaymentId,
  razorpaySignature,
}) {
    
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      throw new Error("RAZORPAY_KEY_SECRET must be set.");
    }

    if (
      typeof orderId !== "string" ||
      typeof razorpayPaymentId !== "string" ||
      typeof razorpaySignature !== "string" ||
      !orderId ||
      !razorpayPaymentId ||
      !razorpaySignature
    ) {
      return false;
    }

    const generatedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${orderId}|${razorpayPaymentId}`)
       .digest("hex");
    

    const expectedBuf = Buffer.from(generatedSignature, "utf8");
    const receivedBuf = Buffer.from(razorpaySignature, "utf8");

    if (expectedBuf.length !== receivedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

module.exports = verifyPaymentSignature;