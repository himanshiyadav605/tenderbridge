import mongoose from "mongoose";

const passwordResetRateLimitSchema = new mongoose.Schema({
  bucketKey: {
    type: String,
    required: true,
    unique: true,
  },
  count: {
    type: Number,
    required: true,
  },
  expiresAt: {
    type: Date,
    required: true,
    expires: 0,
  },
});

export default
  mongoose.models.PasswordResetRateLimit ||
  mongoose.model("PasswordResetRateLimit", passwordResetRateLimitSchema);
