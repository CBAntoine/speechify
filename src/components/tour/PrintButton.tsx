"use client";

import { Icon } from "../icons";

export default function PrintButton() {
  return (
    <button type="button" className="kit-btn" onClick={() => window.print()}>
      <Icon name="print" size={18} />
      Print the poster
    </button>
  );
}
