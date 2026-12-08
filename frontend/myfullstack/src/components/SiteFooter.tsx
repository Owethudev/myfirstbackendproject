import { NavLink } from "react-router-dom";
import "./help-center.css";

export function SiteFooter({ hasBottomNavigation }: { hasBottomNavigation: boolean }) {
  return (
    <footer className={hasBottomNavigation ? "site-utility-footer site-utility-footer--with-nav" : "site-utility-footer"}>
      <div className="site-utility-footer-inner">
        <span>© 2026 SNPL PORT</span>
        <nav aria-label="Footer navigation">
          <NavLink to="/support">Support</NavLink>
          <NavLink to="/faq">FAQs</NavLink>
        </nav>
      </div>
    </footer>
  );
}
