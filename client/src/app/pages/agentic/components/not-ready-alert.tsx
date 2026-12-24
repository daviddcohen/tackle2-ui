import * as React from "react";
import { Alert, Content } from "@patternfly/react-core";

export const NotReadyAlert: React.FC<{
  title: string;
  message?: string;
  action?: string;
}> = ({ title, message, action }) => (
  <Alert isInline variant="warning" component="h2" title={title}>
    {action == null ? (
      message
    ) : (
      <Content>
        {message != null && <Content component="p">{message}</Content>}
        <Content component="p">{action}</Content>
      </Content>
    )}
  </Alert>
);
