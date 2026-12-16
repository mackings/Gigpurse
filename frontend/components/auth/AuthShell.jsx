import { posterFont } from "@/lib/poster-font";
import styles from "./AuthShell.module.css";

// The frame around login, sign-up and the other account forms: a picture on one
// side of a slanted cut and the form on the other. `side` carries over the
// choice made on /role-selection; without one it shows the G.
const SIDES = {
  client: { word: "Hire", picture: styles.crowd },
  musician: { word: "Play", picture: styles.performers },
};

export default function AuthShell({ side, children }) {
  const { word, picture = styles.performers } = SIDES[side] ?? {};

  return (
    <div className={`${styles.shell} ${posterFont.className}`}>
      <div className={styles.art} aria-hidden="true">
        {word ? <span className={styles.word}>{word}</span> : <span className={styles.mark} />}
        <span className={`${styles.picture} ${picture}`} />
      </div>
      <div className={styles.form}>{children}</div>
    </div>
  );
}
