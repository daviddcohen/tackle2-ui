/**
 * A stand-in for `@patternfly/react-log-viewer` in jsdom, where `LogViewer`
 * cannot lay out its virtualized list (it measures text with a canvas).
 *
 * Use it with:
 * `jest.mock("@patternfly/react-log-viewer", () => jest.requireActual("@app/test-config/fake-log-viewer"));`
 *
 * `LogViewer` renders its toolbar, header and lines (in a body with the
 * real one's class), and keeps the props of
 * its last render in `fakeLogViewer.props` (read `scrollToRow`, call
 * `onScroll` to simulate scrolling). Like the real one it is memoized and
 * takes its body's height each time it renders (the real one sizes its list
 * to it): the last one taken is `fakeLogViewer.listHeight`. Its ref's
 * `scrollToItem` is `fakeLogViewer.scrollToItem`. `LogViewerSearch` is a plain search box with
 * next and previous buttons that call the given handlers. Like the real
 * one, the toolbar sees the search through `LogViewerToolbarContext`: the
 * lines containing the text are the matches, the first one is in focus and
 * Next moves to the next one.
 */
import * as React from "react";
import type {
  LogViewerProps,
  LogViewerSearchProps,
} from "@patternfly/react-log-viewer";
import logViewerStyles from "@patternfly/react-log-viewer/dist/esm/LogViewer/css/log-viewer";

export const fakeLogViewer: {
  props?: LogViewerProps;
  listHeight?: number;
  scrollToItem: jest.Mock;
} = {
  props: undefined,
  listHeight: undefined,
  scrollToItem: jest.fn(),
};

export const resetFakeLogViewer = () => {
  fakeLogViewer.props = undefined;
  fakeLogViewer.listHeight = undefined;
  fakeLogViewer.scrollToItem.mockReset();
};

interface FakeSearch {
  searchedInput: string;
  searchedWordIndexes: { rowIndex: number; matchIndex: number }[];
  rowInFocus: { rowIndex: number; matchIndex: number };
  search: (input: string) => void;
  next: () => void;
}

export const LogViewerToolbarContext = React.createContext<FakeSearch | null>(
  null
);

const LogViewerBase = React.memo(
  ({
    viewerRef,
    ...props
  }: LogViewerProps & { viewerRef: React.ForwardedRef<unknown> }) => {
    const bodyRef = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
      fakeLogViewer.props = props;
      fakeLogViewer.listHeight = bodyRef.current?.clientHeight;
    });
    React.useImperativeHandle(viewerRef, () => ({
      scrollToItem: fakeLogViewer.scrollToItem,
    }));
    const lines = Array.isArray(props.data)
      ? props.data
      : (props.data ?? "").split("\n");
    const [searchedInput, setSearchedInput] = React.useState("");
    const [focus, setFocus] = React.useState(0);
    const matches =
      searchedInput === ""
        ? []
        : lines.flatMap((line, rowIndex) =>
            line.includes(searchedInput) ? [{ rowIndex, matchIndex: 0 }] : []
          );
    const search: FakeSearch = {
      searchedInput,
      searchedWordIndexes: matches,
      rowInFocus: matches[focus] ?? { rowIndex: -1, matchIndex: -1 },
      search: (input) => {
        setSearchedInput(input);
        setFocus(0);
      },
      next: () =>
        setFocus((index) => (index + 1) % Math.max(1, matches.length)),
    };
    return (
      <div data-testid="log-viewer">
        <LogViewerToolbarContext.Provider value={search}>
          {props.toolbar}
        </LogViewerToolbarContext.Provider>
        {props.header}
        <div className={logViewerStyles.logViewerMain} ref={bodyRef}>
          <ol aria-label="log lines">
            {lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ol>
        </div>
      </div>
    );
  }
);
LogViewerBase.displayName = "FakeLogViewerBase";

export const LogViewer = React.forwardRef<unknown, LogViewerProps>(
  (props, ref) => <LogViewerBase viewerRef={ref} {...props} />
);
LogViewer.displayName = "FakeLogViewer";

export const LogViewerSearch: React.FC<LogViewerSearchProps> = ({
  placeholder,
  onChange,
  onNextClick,
  onPreviousClick,
  "aria-label": ariaLabel,
}) => {
  const [value, setValue] = React.useState("");
  const search = React.useContext(LogViewerToolbarContext);
  return (
    <div>
      <input
        type="text"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          search?.search(event.target.value);
          onChange?.(
            event as React.FormEvent<HTMLInputElement>,
            event.target.value
          );
        }}
      />
      <button
        type="button"
        onClick={(event) => onPreviousClick?.(event as never)}
      >
        Previous
      </button>
      <button
        type="button"
        onClick={(event) => {
          search?.next();
          onNextClick?.(event as never);
        }}
      >
        Next
      </button>
    </div>
  );
};
