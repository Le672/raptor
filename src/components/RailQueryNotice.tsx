import { TriangleAlert } from "lucide-react";
import { railFeatureUrl } from "../lib/rail-navigation";

type QueryFeature = "tickets" | "transfer";

export function RailQueryNotice({ feature, onSwitch }: { feature: QueryFeature; onSwitch?: () => void }) {
  const tickets = feature === "tickets";
  return <p role="note" className="rail-transfer-purpose rail-query-notice">
    <TriangleAlert size={15} aria-hidden="true"/>
    <span>{tickets ? "此工具仅用于直达车次的余票查询与监控。需要换乘，请打开" : "此工具仅用于中转查询。查询直达车次，请打开"}
      <a href={railFeatureUrl(tickets ? "transfer" : "tickets")} onClick={event => {
        if (!onSwitch || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onSwitch();
      }}>{tickets ? "中转行程" : "余票查询与监控"}</a>。
    </span>
  </p>;
}
