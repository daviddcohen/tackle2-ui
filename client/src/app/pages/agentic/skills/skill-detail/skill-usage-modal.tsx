import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";

import { FilterType } from "@app/components/FilterToolbar";
import { FilterControl } from "@app/components/FilterToolbar/FilterControl";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { KeyWithValueType } from "@app/utils/type-utils";

import { useModalLayerEscape } from "../../components/modal-layer-escape";

export interface SkillUsageModalProps<
  TItem extends { id: string | number; name: string },
> {
  title: string;
  /** Names the skill: PF cuts a title to one line, not a description. */
  description: string;
  items: TItem[];
  /** The table of one page of items. */
  children: (
    pageItems: TItem[],
    noDataEmptyState: React.ReactNode
  ) => React.ReactNode;
  onClose: () => void;
}

/** The whole of a list that the skill's Usage tab shows the start of. */
export const SkillUsageModal = <
  TItem extends { id: string | number; name: string },
>({
  title,
  description,
  items,
  children,
  onClose,
}: SkillUsageModalProps<TItem>) => {
  const { t } = useTranslation();
  const {
    currentPageItems,
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationToolbarItemProps,
      paginationProps,
    },
  } = useLocalTableControls({
    tableName: "skill-usage",
    // TypeScript cannot tell this from the type parameter's constraint.
    idProperty: "id" as KeyWithValueType<TItem, string | number>,
    items,
    columnNames: { name: t("terms.name") },
    isFilterEnabled: true,
    isPaginationEnabled: true,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText: t("agentic.skill.filterByName"),
        getItemValue: ({ name }) => name,
      },
    ],
    initialItemsPerPage: 10,
  });

  const {
    filterCategories: [nameFilter],
    filterValues,
    setFilterValues,
  } = filterToolbarProps;

  // Escape closes an open menu or popover, not the dialog and its search.
  const layerEscape = useModalLayerEscape({ onClose });

  return (
    <Modal
      {...layerEscape}
      isOpen
      variant="medium"
      position="top"
      onClose={onClose}
      aria-labelledby="skill-usage-modal-title"
      aria-describedby="skill-usage-modal-description"
      // One height, so that the search field and the footer stay in place.
      // PatternFly's Modal has no option for it.
      style={{
        height: "var(--pf-v6-c-modal-box--m-align-top--MaxHeight)",
      }}
    >
      <ModalHeader
        labelId="skill-usage-modal-title"
        title={title}
        descriptorId="skill-usage-modal-description"
        description={description}
      />
      <ModalBody>
        <Toolbar {...toolbarProps}>
          <ToolbarContent>
            {/* FilterToolbar would add a category menu for one filter. */}
            <FilterControl
              category={nameFilter}
              filterValue={filterValues.name}
              setFilterValue={(name) => setFilterValues({ name })}
              showToolbarItem
            />
            <ToolbarItem
              {...paginationToolbarItemProps}
              // A phone has no room for it beside the search field.
              visibility={{ default: "hidden", md: "visible" }}
            >
              <SimplePagination
                idPrefix="skill-usage-modal"
                isTop
                isCompact
                paginationProps={paginationProps}
                paginationAriaLabel={t("agentic.common.paginationTop", {
                  name: title,
                })}
                menuAppendTo="inline"
              />
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>
        {children(
          currentPageItems,
          <NoDataEmptyState
            title={t("message.noResultsFoundTitle")}
            actions={
              <Button variant="link" onClick={() => setFilterValues({})}>
                {t("actions.clearAllFilters")}
              </Button>
            }
          />
        )}
        <SimplePagination
          idPrefix="skill-usage-modal"
          isTop={false}
          paginationProps={paginationProps}
          paginationAriaLabel={t("agentic.common.paginationBottom", {
            name: title,
          })}
          menuAppendTo="inline"
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="primary" onClick={onClose}>
          {t("actions.close")}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
