import * as React from "react";
import { Alert, Content } from "@patternfly/react-core";

/**
 * Says the Hub reports an object not Ready: what that stops, then the
 * controller's own reason when it gives one. Its title is an `h2`, like the
 * page's sections.
 */
export const NotReadyAlert: React.FC<{
  title: string;
  /** What the object being not ready stops. */
  body: string;
  /** The controller's message. */
  message?: string;
}> = ({ title, body, message }) => (
  <Alert isInline variant="warning" component="h2" title={title}>
    <Content>
      <Content component="p">{body}</Content>
      {message != null && <Content component="p">{message}</Content>}
    </Content>
  </Alert>
);
