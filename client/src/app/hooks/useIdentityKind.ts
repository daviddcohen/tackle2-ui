import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { isAgenticEnabled } from "@app/Constants";
import { capabilities } from "@app/agentic/capabilities";
import {
  AWS_ACCESS_KEY_KIND,
  GCP_SERVICE_ACCOUNT_KIND,
  PROPOSED_IDENTITY_KINDS,
  ProposedIdentityKind,
} from "@app/api/agentic/proposed";
import { IdentityKind, IdentityKinds } from "@app/api/models";

const KIND_META: Map<IdentityKind, { labelKey: string }> = new Map([
  ["source", { labelKey: "identityKind.source" }],
  ["maven", { labelKey: "identityKind.maven" }],
  ["proxy", { labelKey: "identityKind.proxy" }],
  ["basic-auth", { labelKey: "identityKind.basic-auth" }],
  ["bearer", { labelKey: "identityKind.bearer" }],
]);

/** The model provider credentials, offered with the agentic UI while `providers` is on. */
const PROPOSED_KIND_META: Map<ProposedIdentityKind, { labelKey: string }> =
  new Map([
    [
      GCP_SERVICE_ACCOUNT_KIND,
      { labelKey: "agentic.provider.credentialKinds.gcp-service-account" },
    ],
    [
      AWS_ACCESS_KEY_KIND,
      { labelKey: "agentic.provider.credentialKinds.aws-access-key" },
    ],
  ]);

export const useIdentityKind = () => {
  const { t } = useTranslation();
  const hasProposedKinds = isAgenticEnabled && capabilities.providers;

  const kindFilterOptions = useMemo(
    () =>
      [
        ...Array.from(KIND_META.entries()),
        ...(hasProposedKinds ? Array.from(PROPOSED_KIND_META.entries()) : []),
      ].map(([key, meta]) => ({
        value: key,
        label: t(meta.labelKey),
      })),
    [t, hasProposedKinds]
  );

  const kindLabels: Record<string, string> = useMemo(
    () =>
      Object.fromEntries([
        ...IdentityKinds.map((key) => [
          key,
          t(KIND_META.get(key)?.labelKey ?? key),
        ]),
        ...(hasProposedKinds
          ? PROPOSED_IDENTITY_KINDS.map((key) => [
              key,
              t(PROPOSED_KIND_META.get(key)?.labelKey ?? key),
            ])
          : []),
      ]),
    [t, hasProposedKinds]
  );

  return {
    kindFilterOptions,
    kindLabels,
  };
};
