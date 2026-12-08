import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
      index: true,
    },
    passwordResetTokenExpiresAt: {
      type: Date,
      select: false,
    },
    passwordResetLastUsedTokenHash: {
      type: String,
      select: false,
      index: true,
    },
    isEmailVerified: {
      type: Boolean,
      required: true,
      default: true,
    },
    emailVerificationTokenHash: {
      type: String,
      select: false,
      index: true,
    },
    emailVerificationTokenExpiresAt: {
      type: Date,
      select: false,
    },
    emailVerificationLastUsedTokenHash: {
      type: String,
      select: false,
      index: true,
    },
    role: {
      type: String,
      enum: ["msme", "admin"],
      default: "msme",
      required: true,
    },
  },
  { timestamps: true }
);

export default mongoose.models.User || mongoose.model("User", userSchema);
