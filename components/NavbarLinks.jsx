"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import styles from "./Navbar.module.css";

export default function NavbarLinks({ signedIn }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const links = [
    { href: "/", label: "Home" },
    { href: "/tenders", label: "Browse Tenders" },
    { href: "/about", label: "About" },
    ...(signedIn
      ? [{ href: "/account", label: "Account" }]
      : [
          { href: "/login", label: "Login" },
          { href: "/register", label: "Register", isPrimary: true },
        ]),
  ];

  function isActive(href) {
    return pathname === href || (href !== "/" && pathname?.startsWith(`${href}/`));
  }

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <div className={styles.navControls}>
      <button
        type="button"
        className={styles.menuToggle}
        aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-controls="primary-navigation"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span />
        <span />
        <span />
      </button>

      <div
        id="primary-navigation"
        className={`${styles.links} ${menuOpen ? styles.linksOpen : ""}`}
      >
        {links.map(({ href, label, isPrimary }) => (
          <Link
            key={href}
            href={href}
            className={`${styles.link} ${isPrimary ? styles.registerLink : ""} ${
              isActive(href) ? styles.activeLink : ""
            }`}
            aria-current={isActive(href) ? "page" : undefined}
            onClick={closeMenu}
          >
            {label}
          </Link>
        ))}
        {signedIn ? (
          <form action="/api/auth/logout" method="POST" className={styles.logoutForm}>
            <button type="submit" className={styles.link}>
              Logout
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
