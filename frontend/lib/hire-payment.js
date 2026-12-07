import { apiGet, apiPost } from "@/lib/api";

// The checkout link for the payment that confirms a hire: the first payment
// made when the client picked a talent or a booking was accepted.
export async function hirePaymentURL(contractOrId) {
  let contract = contractOrId;
  if (typeof contractOrId === "string") {
    const found = await apiGet(`/contracts?id=${contractOrId}`);
    contract = Array.isArray(found) ? found[0] : found;
  }
  if (!contract?.hire_milestone_id) {
    throw new Error("This hire has no payment to make — open the contract to see where it stands.");
  }
  const result = await apiPost("/milestones/fund", { contract_id: contract.id, milestone_id: contract.hire_milestone_id });
  return result?.payment_url;
}

// Plain-language messages for the errors hiring and paying can hit. A
// missing bank account is the client's when hiring, and the talent's when
// paying.
export function hireErrorMessage(err, stage = "hire") {
  switch (err?.code) {
    case "payout_account_required":
      if (stage === "pay") {
        return "The talent hasn't added their bank account yet. We've asked them to, and you can pay once they have.";
      }
      return "Add your bank account on the Wallet page first. It's where a refund would be sent.";
    case "payment_required":
      return "You have a dispute settlement waiting to be paid. Pay it from your contracts before hiring.";
    case "phone_required":
      return "Add a phone number to your account before paying.";
    default:
      return err?.message || "Something went wrong. Please try again.";
  }
}
