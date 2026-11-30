import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { DetailFactsProps } from "@app/pages/agentic/components/detail-section";

/** One term and its value in a facts list. */
export type Fact = DetailFactsProps["facts"][number];

/** Builds a link that carries the page's breadcrumb trail. */
export type LinkTo = (pathname: string, search?: string) => LinkTarget;
