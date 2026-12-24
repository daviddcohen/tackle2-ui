import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  List,
  ListItem,
  Panel,
  PanelMain,
  Popover,
  Skeleton,
} from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { EntityId } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

export interface UsedByPopoverProps<T extends { id: EntityId; name: string }> {
  users: T[];
  isLoaded: boolean;
  isError: boolean;
  /** The popover title, such as "Used by 2 agents". */
  title: string;
  /** The toggle text, such as "2 agents". */
  toggleText: string;
  /** One user in the list, such as a link to it; its name by default. */
  renderUser?: (user: T) => React.ReactNode;
}

/** A "Used by" table cell: the count, which opens the list. */
export const UsedByPopover = <T extends { id: EntityId; name: string }>({
  users,
  isLoaded,
  isError,
  title,
  toggleText,
  renderUser = (user) => user.name,
}: UsedByPopoverProps<T>) => {
  const { t } = useTranslation();
  if (isError) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (!isLoaded) return <Skeleton screenreaderText={t("terms.loading")} />;
  if (users.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  return (
    <Popover
      headerContent={title}
      bodyContent={
        // A long list scrolls inside the popover, which stays on screen.
        <Panel isScrollable>
          <PanelMain maxHeight="20rem">
            <List isPlain>
              {users.map((user) => (
                <ListItem key={user.id}>{renderUser(user)}</ListItem>
              ))}
            </List>
          </PanelMain>
        </Panel>
      }
    >
      {/* An inline link wraps: "2 models" stays on one line. */}
      <Button variant="link" isInline className={textStyles.textNowrap}>
        {toggleText}
      </Button>
    </Popover>
  );
};
