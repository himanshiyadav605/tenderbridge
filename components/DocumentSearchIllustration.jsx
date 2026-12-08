import styles from "./DocumentSearchIllustration.module.css";

export default function DocumentSearchIllustration() {
  return (
    <div
      className={styles.illustration}
      role="img"
      aria-label="A tender document being examined with a magnifying glass"
    >
      <div className={styles.outlineBack} aria-hidden="true" />
      <div className={styles.outlineFront} aria-hidden="true" />

      <div className={styles.document} aria-hidden="true">
        <span className={styles.fold} />
        <span className={`${styles.line} ${styles.lineOne}`} />
        <span className={`${styles.line} ${styles.lineTwo}`} />
        <span className={`${styles.line} ${styles.lineThree}`} />
        <span className={`${styles.line} ${styles.lineFour}`} />
      </div>

      <div className={styles.magnifier} aria-hidden="true">
        <span className={styles.lens} />
        <span className={styles.handle} />
      </div>
    </div>
  );
}
