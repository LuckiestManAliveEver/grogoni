import type { PublicAgentMandate } from "@grogoni/shared-types";
import { staffGateLabels } from "./agent-mandate";

const abilities = [
  { key: "negotiates", label: "Negotiate the price" },
  { key: "offersCredit", label: "Agree to pay-later terms" },
  { key: "substitutesOutOfStock", label: "Suggest a substitute when something is out of stock" }
] as const;

/**
 * Whether the shop let its agent do more than quote catalogue prices and take orders. Every shop
 * has a person confirm payments and the like, so those alone are not worth a box on the page.
 */
export function storefrontMandateHasDetail(mandate: PublicAgentMandate): boolean {
  return abilities.some((ability) => mandate[ability.key]);
}

/**
 * What a shop let its agent do, shown to a buyer on the shop's own page
 * (docs/marketplace/agent-mandates.md). Collapsed by default so the chat stays first.
 */
export function StorefrontAgentMandate(props: {
  businessName: string;
  mandate: PublicAgentMandate;
}) {
  const can = abilities.filter((ability) => props.mandate[ability.key]);
  const cannot = abilities.filter((ability) => !props.mandate[ability.key]);
  const gates = props.mandate.confirmedByShopStaff;
  return (
    <details className="storefront-agent-mandate">
      <summary>What this shop&apos;s agent can agree to</summary>
      <div className="storefront-agent-mandate-groups">
        <section aria-label="The agent can">
          <h4>It can</h4>
          <ul>
            <li>Answer from the shop&apos;s catalogue and take your order</li>
            {can.map((ability) => (
              <li key={ability.key}>{ability.label}</li>
            ))}
          </ul>
        </section>
        {cannot.length === 0 ? null : (
          <section aria-label="The agent cannot">
            <h4>It cannot</h4>
            <ul>
              {cannot.map((ability) => (
                <li key={ability.key}>{ability.label}</li>
              ))}
            </ul>
          </section>
        )}
        {gates.length === 0 ? null : (
          <section aria-label="A person confirms">
            <h4>A person at {props.businessName} confirms</h4>
            <ul>
              {gates.map((gate) => (
                <li key={gate}>{staffGateLabels[gate]}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <p className="shell-note">
        {props.businessName} set these. Its exact limits stay private to the shop.
      </p>
    </details>
  );
}
