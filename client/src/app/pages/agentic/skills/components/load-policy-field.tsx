import * as React from "react";
import { useTranslation } from "react-i18next";
import { FormGroup, Radio } from "@patternfly/react-core";

import { SkillLoadPolicy } from "@app/agentic";

export const LOAD_POLICIES: SkillLoadPolicy[] = ["skill", "rule"];

export const LoadPolicyField: React.FC<{
  value: SkillLoadPolicy;
  onChange: (value: SkillLoadPolicy) => void;
}> = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <FormGroup
      role="radiogroup"
      isStack
      fieldId="skill-load-policy"
      label={t("agentic.skill.loadPolicy.label")}
    >
      {LOAD_POLICIES.map((policy) => (
        <Radio
          key={policy}
          id={`skill-load-policy-${policy}`}
          name="skill-load-policy"
          label={t(`agentic.skill.loadPolicy.${policy}`)}
          description={t(`agentic.skill.loadPolicy.${policy}Description`)}
          isChecked={value === policy}
          onChange={() => onChange(policy)}
        />
      ))}
    </FormGroup>
  );
};
