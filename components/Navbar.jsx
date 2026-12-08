import Link from "next/link";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE } from "../lib/session";
import NavbarLinks from "./NavbarLinks";
import styles from "./Navbar.module.css";

export default async function Navbar() {
  const cookieStore = await cookies();
  const session = readSession(cookieStore.get(SESSION_COOKIE)?.value);
  const signedIn = session.state === "ok";

  return (
    <nav className={styles.nav}>
      <div className={styles.navInner}>
        <Link href="/" className={styles.brand} aria-label="TenderBridge home">
          <span>Tender</span>
          <span className={styles.brandAccent}>Bridge</span>
          <span className={styles.brandSeparator} aria-hidden="true" />
        </Link>
        <NavbarLinks signedIn={signedIn} />
      </div>
    </nav>
  );
}
