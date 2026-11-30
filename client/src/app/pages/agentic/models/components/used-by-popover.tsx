import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  List,
  ListItem,
  Popover,
  Skeleton,
} from "@patternfly/react-core";

import { EntityId } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

export interface UsedByPopoverProps<T extends { id: EntityId; name: string }> {
  /** The users, in the order they are listed. */
  users: T[];
  /** The users have loaded: until then the cell is a skeleton. */
  isLoaded: boolean;
  /** Loading them failed: the cell reads "Unavailable", never "Not used". */
  isError: boolean;
  /** The text for no users, such as "Not used". */
  notUsed: string;
  /** The popover title, such as "Used by 2 agents". */
  title: string;
  /** The toggle text, such as "2 agents". */
  toggleText: string;
  /** One user in the list, such as a link to it; its name by default. */
  renderUser?: (user: T) => React.ReactNode;
  /** A single user shows as itself in the cell, without a popover. */
  showSingleUser?: boolean;
}

/**
 * A "Used by" table cell: what uses the row's entity, listed in a popover
 * opened from a link button that counts them.
 */
export const UsedByPopover = <T extends { id: EntityId; name: string }>({
  users,
  isLoaded,
  isError,
  notUsed,
  title,
  toggleText,
  renderUser = (user) => user.name,
  showSingleUser = false,
}: UsedByPopoverProps<T>) => {
  const { t } = useTranslation();
  if (isError) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  if (!isLoaded) return <Skeleton screenreaderText={t("terms.loading")} />;
  if (users.length === 0) return <EmptyTextMessage message={notUsed} />;
  if (showSingleUser && users.length === 1) return <>{renderUser(users[0])}</>;
  return (
    <Popover
      headerContent={title}
      bodyContent={
        <List isPlain>
          {users.map((user) => (
            <ListItem key={user.id}>{renderUser(user)}</ListItem>
          ))}
        </List>
      }
    >
      <Button variant="link" isInline>
        {toggleText}
      </Button>
    </Popover>
  );
};
