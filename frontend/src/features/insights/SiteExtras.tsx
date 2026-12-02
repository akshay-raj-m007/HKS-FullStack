import { useEffect, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { reportVisit, subscribeTracking, trackingState } from "./tracker";
import "./site-extras.css";

/** Page-view reporting, its disclosure, and the discreet owner entrance. */
export function SiteExtras() {
  const { pathname } = useLocation();
  const { loading } = useAuth();
  const enabled = useSyncExternalStore(subscribeTracking, trackingState);
  const dashboard = pathname === "/insights";
  useEffect(() => {
    // Wait for session restoration so a signed-in visit is attributed.
    if (!loading && !dashboard) void reportVisit(pathname);
  }, [pathname, loading, dashboard]);
  if (dashboard || import.meta.env.VITE_DEMO_MODE === "true") return null;
  return (
    <div className="site-extras">
      {enabled && (
        <span>This site records visit, device and network details.</span>
      )}
      <Link to="/insights" className="owner-entry" aria-label="Owner area">
        <Lock size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}
