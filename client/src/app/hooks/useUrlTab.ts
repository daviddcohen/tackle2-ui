import { useLocation, useNavigate } from "react-router";

/**
 * The open tab of a page, kept in the URL. A tab that does not exist becomes
 * `fallback`.
 */
export const useUrlTab = <T extends string>(
  tabs: readonly T[],
  fallback: T
): [T, (key: string | number) => void] => {
  const navigate = useNavigate();
  const location = useLocation();
  const requested = new URLSearchParams(location.search).get("tab");
  const activeTab = tabs.find((tab) => tab === requested) ?? fallback;
  const setActiveTab = (key: string | number) => {
    const tab = tabs.find((candidate) => candidate === key);
    if (tab == null) {
      return;
    }
    const next = new URLSearchParams(location.search);
    next.set("tab", tab);
    navigate(
      {
        pathname: location.pathname,
        search: next.toString(),
        hash: location.hash,
      },
      { replace: true }
    );
  };
  return [activeTab, setActiveTab];
};

export const tabPanelId = (page: string, tab: string) =>
  `${page}-tab-panel-${tab}`;
