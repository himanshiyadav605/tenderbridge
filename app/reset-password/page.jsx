import Link from "next/link";
import ResetPasswordForm from "../../components/ResetPasswordForm";

export const metadata = {
  title: "Reset Password | TenderBridge",
  description: "Set a new password for your TenderBridge account.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({ searchParams }) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[url('/tenderbridge_login_background.png')] bg-cover bg-center bg-no-repeat px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-md rounded-lg border border-white/60 bg-white/90 p-8 shadow-xl backdrop-blur-sm">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-navy">
            Account Access
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-gray-900">
            Set a new password
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Choose a new password for your TenderBridge account.
          </p>
        </div>

        <ResetPasswordForm token={token} />

        <div className="mt-6 text-center text-sm text-gray-600">
          <Link href="/login" className="font-medium text-brand-accent-text hover:text-brand-accent-text-hover hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
