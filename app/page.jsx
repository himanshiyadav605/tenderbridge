import Link from "next/link";
import DocumentSearchIllustration from "../components/DocumentSearchIllustration";
import styles from "./Home.module.css";

export default function Home() {
  return (
    <section className={styles.hero}>
      <div className={styles.heroContent}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>
            <span aria-hidden="true" />
            Government Tender Discovery for MSMEs
          </p>

          <h1 className={styles.heading}>
            Find Government Tenders
            <br className={styles.desktopBreak} />
            {" "}for Your Business
          </h1>

          <p className={styles.description}>
            Discover relevant government opportunities, compare eligibility requirements and find
            tenders that match your business profile.
          </p>

          <div className={styles.actions}>
            <Link href="/tenders" className={`${styles.button} ${styles.primaryButton}`}>
              Explore Tenders <span aria-hidden="true">→</span>
            </Link>
            <Link href="/register" className={`${styles.button} ${styles.secondaryButton}`}>
              Create Your Profile
            </Link>
          </div>
        </div>

        <div className={styles.illustration}>
          <DocumentSearchIllustration />
        </div>
      </div>
    </section>
  );
}
