import { orderMail } from "@/lib/mail";
import { PUBLIC_CONFIG } from "@/lib/site";
import CopyBox from "./CopyBox";

/** When there's an address but no form: opens the visitor's mail app, and shows the address for anyone without one. */
export default function MailUs({ map, place }: { map?: string; place?: string }) {
  const to = PUBLIC_CONFIG.contactEmail;
  return (
    <div className="mail-us">
      <a className="biz-btn" href={orderMail(to, { map, place })}>
        Write us an email
      </a>
      <p className="biz-small">No mail app on this device? Copy the address and write from anywhere.</p>
      <CopyBox text={to} label="address" />
    </div>
  );
}
