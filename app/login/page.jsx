import Link from "next/link";
import { redirect } from "next/navigation";
import LoginForm from "../../components/LoginForm";
import { getCurrentUser } from "../../lib/current-user";

export const metadata = {
  title: "Login | TenderBridge",
  description: "Sign in to your TenderBridge account.",
};

function noticeFor(error) {
  if (error === "expired") {
    return "Your session has expired. Please sign in again.";
  }
  if (error === "invalid") {
    return "Your session is no longer valid. Please sign in again.";
  }
  return "";
}

export default async function LoginPage({ searchParams }) {
  const result = await getCurrentUser();
  if (result.user) {
    redirect("/account");
  }

  const params = await searchParams;
  const notice = noticeFor(typeof params.error === "string" ? params.error : "");

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[url('/tenderbridge_login_background.png')] bg-cover bg-center bg-no-repeat px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-md rounded-lg border border-white/60 bg-white/90 p-8 shadow-xl backdrop-blur-sm">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-navy">
            Account Access
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-gray-900">
            Sign In to TenderBridge
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Sign in with the email and password stored for your account.
          </p>
        </div>

        <LoginForm notice={notice} />

        <div className="mt-6 text-center text-sm text-gray-600">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-medium text-brand-accent-text hover:text-brand-accent-text-hover hover:underline">
            Register here
          </Link>
        </div>
      </div>
    </div>
  );
}
