import { posterFont } from "@/lib/poster-font";
import account from "@/components/account/account.module.css";
import styles from "@/app/wallet/wallet.module.css";

// Popups open outside the page, so they carry its look themselves.
export const popupClassName = `${account.dialog} ${styles.popup} ${posterFont.className}`;
