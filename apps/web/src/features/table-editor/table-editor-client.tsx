"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import {
  flexRender,
  tableFeatures,
  useTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Search,
  Plus,
  MoreVertical,
  Expand,
  Table2,
  X,
  ChevronLeft,
} from "lucide-react";

import { tableEditorAction } from "@/features/table-editor/action";
import { AddColumnDialog } from "@/features/table-editor/add-column-dialog";
import { CreateTableDrawer } from "@/features/table-editor/create-table-drawer";
import type { TableDefinition } from "@fmbase/types";
import { cn } from "cn";
import { TABLE_EDITOR_INTENT } from "@fmbase/constants";

/** 只用 core 特性：没有排序/筛选/分页，行直接用 getAllCells()。 */
const tableFeaturesSet = tableFeatures({});

type DataRow = Record<string, unknown>;
type DataColumnDef = ColumnDef<typeof tableFeaturesSet, DataRow>;

interface TableEditorClientProps {
  oSlug: string;
  pSlug: string;
  databaseSchema: string;
  initialTables: string[];
}

interface OpenTab {
  tableName: string;
  info: TableDefinition | null;
  rows: DataRow[];
  count: number;
  loading: boolean;
}

export function TableEditorClient({
  oSlug,
  pSlug,
  databaseSchema,
  initialTables,
}: TableEditorClientProps) {
  const projectKey = `${oSlug}/${pSlug}`;
  const [tables, setTables] = useState<string[]>(initialTables);
  const lastProjectKeyRef = useRef(projectKey);

  const [search, setSearch] = useState("");
  const [activeTable, setActiveTable] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<OpenTab[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<DataRow | null>(null);
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);

  const openTabsRef = useRef<OpenTab[]>(openTabs);

  /**
   * openTabsRef.current 是 openTabs「state」 的同步镜像。
   * crud操作时必须调用updateOpenTabs，传入方法用于更新openTabsRef.current
   * 随后在updateOpenTabs内部，使用传入的方法和已保存的ref，生成next，并更新openTabs和openTabsRef.current
   */
  const updateOpenTabs = useCallback(
    (updater: (prev: OpenTab[]) => OpenTab[]) => {
      const next = updater(openTabsRef.current);
      openTabsRef.current = next;
      setOpenTabs(next);
    },
    [],
  );

  // 用于逻辑判断，tableFetchGenRef:Map<string, number> 为每张表记录当前的“代次编号”
  const tableFetchGenRef = useRef<Map<string, number>>(new Map());

  /**
   * @description 请求有效性检查,「gen」= generation 按表名维护代次编号
   * 「beginTableFetch」把这张表的编号加 1 并写回，同时返回新编号（gen）
   * 调用它就意味着“这张表又发起了一次新请求，或进行了一次失效操作”。
   */
  const beginTableFetch = useCallback((tableName: string) => {
    const gen = (tableFetchGenRef.current.get(tableName) ?? 0) + 1;
    tableFetchGenRef.current.set(tableName, gen);
    return gen;
  }, []);

  // 判断某个请求在发起时拿到的 gen 是否已经不等于该表当前的编号。如果不相等，说明它发起之后又有新的请求或失效动作，这个响应已经过期，应当丢弃。
  const isTableFetchStale = useCallback(
    (tableName: string, gen: number) =>
      (tableFetchGenRef.current.get(tableName) ?? 0) !== gen,
    [],
  );

  // 切换项目时，上一个项目的表名、已打开的页签、选中项全部失效
  useEffect(() => {
    if (lastProjectKeyRef.current === projectKey) return;
    lastProjectKeyRef.current = projectKey;
    setTables(initialTables);
    openTabsRef.current = [];
    setOpenTabs([]);
    setActiveTab(null);
    setActiveTable(null);
    setExpandedRow(null);
    setSearch("");
  }, [projectKey, initialTables]);

  const openTable = useCallback(
    async (tableName: string) => {
      setActiveTable(tableName);
      setActiveTab(tableName);

      const alreadyOpen = openTabsRef.current.some(
        (t) => t.tableName === tableName,
      );

      if (alreadyOpen) return;

      // 清理过期页签
      updateOpenTabs((prev) => [
        ...prev,
        { tableName, info: null, rows: [], count: 0, loading: true },
      ]);

      const fetchGen = beginTableFetch(tableName);

      const formData = new FormData();
      formData.set("intent", TABLE_EDITOR_INTENT.FETCH_TABLE);
      formData.set("tableName", tableName);

      const result = await tableEditorAction({ oSlug, pSlug }, {}, formData);

      // 响应期间用户触发了新的请求，则丢弃响应，立刻返回
      if (isTableFetchStale(tableName, fetchGen)) return;
      // 请求失败时，将tablename状态关闭后返回
      if (result.error || !result.tableData) {
        updateOpenTabs((prev) => prev.filter((t) => t.tableName !== tableName));
        return;
      }

      const { definition, rows, count } = result.tableData;
      updateOpenTabs((prev) =>
        prev.map((t) =>
          t.tableName === tableName
            ? { ...t, info: definition, rows, count, loading: false }
            : t,
        ),
      );
    },
    [oSlug, pSlug, updateOpenTabs, beginTableFetch, isTableFetchStale],
  );

  const refreshTable = useCallback(
    async (tableName: string) => {
      const fetchGen = beginTableFetch(tableName);

      updateOpenTabs((prev) =>
        prev.map((t) =>
          t.tableName === tableName ? { ...t, loading: true } : t,
        ),
      );

      const formData = new FormData();
      formData.set("intent", TABLE_EDITOR_INTENT.FETCH_TABLE);
      formData.set("tableName", tableName);

      const result = await tableEditorAction({ oSlug, pSlug }, {}, formData);

      if (isTableFetchStale(tableName, fetchGen)) return;

      if (result.error || !result.tableData) {
        updateOpenTabs((prev) =>
          prev.map((t) =>
            t.tableName === tableName ? { ...t, loading: false } : t,
          ),
        );
        return;
      }

      const { definition, rows, count } = result.tableData;
      updateOpenTabs((prev) =>
        prev.map((t) =>
          t.tableName === tableName
            ? { ...t, info: definition, rows, count, loading: false }
            : t,
        ),
      );
    },
    [oSlug, pSlug, updateOpenTabs, beginTableFetch, isTableFetchStale],
  );

  const closeTab = useCallback(
    (tableName: string) => {
      const remaining = openTabsRef.current.filter(
        (t) => t.tableName !== tableName,
      );
      // 打断其余请求
      beginTableFetch(tableName);
      updateOpenTabs(() => remaining);

      const fallback = remaining.at(-1)?.tableName ?? null;
      setActiveTab((tab) => (tab === tableName ? fallback : tab));
      setActiveTable((table) => (table === tableName ? fallback : table));
    },
    [updateOpenTabs, beginTableFetch],
  );

  const deleteTable = async (tableName: string) => {
    // 打断其余请求
    beginTableFetch(tableName);

    setTables((prev) => prev.filter((t) => t !== tableName));
    closeTab(tableName);

    const formData = new FormData();
    formData.set("intent", TABLE_EDITOR_INTENT.DELETE_TABLE);
    formData.set("tableName", tableName);

    const result = await tableEditorAction({ oSlug, pSlug }, {}, formData);
    if (result.error) {
      setTables((prev) =>
        prev.includes(tableName) ? prev : [...prev, tableName].sort(),
      );
    }
  };

  const onTableCreated = (tableName: string) => {
    setTables((prev) =>
      prev.includes(tableName) ? prev : [...prev, tableName].sort(),
    );
    setCreateDrawerOpen(false);
    // 不await，不return，不关心返回值。
    void openTable(tableName);
  };

  const selectTab = useCallback((tableName: string) => {
    setActiveTab(tableName);
    setActiveTable(tableName);
    // 展开的行属于旧表，换页签后必须关掉，否则详情面板会拿错列定义
    setExpandedRow(null);
  }, []);

  const filteredTables = tables.filter((t) =>
    t.toLowerCase().includes(search.toLowerCase()),
  );

  const currentTab = openTabs.find((t) => t.tableName === activeTab);

  const backToTableList = () => {
    setActiveTab(null);
    setActiveTable(null);
  };

  const listPanel = (
    <TableListPanel
      databaseSchema={databaseSchema}
      search={search}
      onSearchChange={setSearch}
      filteredTables={filteredTables} // 按search过滤后的表名列表
      activeTable={activeTable}
      onOpenTable={openTable}
      onNewTable={() => setCreateDrawerOpen(true)}
      onDeleteTable={deleteTable}
      className="md:border-r md:border-border"
    />
  );

  const mainPanel = (
    <EditorMainPanel
      orgSlug={oSlug}
      projectSlug={pSlug}
      openTabs={openTabs}
      activeTab={activeTab}
      currentTab={currentTab}
      onSelectTab={selectTab}
      onCloseTab={closeTab}
      onExpandRow={setExpandedRow}
      onRefreshTable={refreshTable}
      showMobileBack={false}
    />
  );

  const mobileMainPanel = (
    <EditorMainPanel
      orgSlug={oSlug}
      projectSlug={pSlug}
      openTabs={openTabs}
      activeTab={activeTab}
      currentTab={currentTab}
      onSelectTab={selectTab}
      onCloseTab={closeTab}
      onExpandRow={setExpandedRow}
      onRefreshTable={refreshTable}
      showMobileBack
      onMobileBack={backToTableList}
    />
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-1 overflow-hidden">
      {/* Mobile: full-width list OR table view */}
      <div className="flex h-full min-h-0 w-full flex-col md:hidden">
        {activeTab ? mobileMainPanel : listPanel}
      </div>

      {/* Desktop: resizable split pane */}
      <div className="hidden h-full min-h-0 w-full md:flex">
        <ResizablePanelGroup
          orientation="horizontal"
          className="h-full w-full min-h-0"
          defaultLayout={{ "table-list": 20, "table-main": 80 }}
        >
          <ResizablePanel
            id="table-list"
            defaultSize="20"
            minSize="15"
            maxSize="30"
          >
            {listPanel}
          </ResizablePanel>

          <ResizableHandle withHandle />

          <ResizablePanel id="table-main" defaultSize="80" minSize="50">
            {mainPanel}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      <Sheet open={!!expandedRow} onOpenChange={() => setExpandedRow(null)}>
        <SheetContent
          side="right"
          className="flex h-full w-full max-w-full flex-col gap-0 p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b px-4 py-4">
            <SheetTitle>
              View row from <span className="font-mono">{activeTab}</span>
            </SheetTitle>
          </SheetHeader>
          {expandedRow && currentTab?.info && (
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {currentTab.info.columns.map((col) => (
                <div key={col.name} className="space-y-1">
                  <p className="text-sm font-medium">{col.name}</p>
                  <p className="text-xs text-muted-foreground">{col.type}</p>
                  {col.foreignKey && (
                    <p className="text-xs text-muted-foreground">
                      Foreign key →{" "}
                      <span className="font-mono">
                        {col.foreignKey.table}.{col.foreignKey.column}
                      </span>
                    </p>
                  )}
                  <Input
                    readOnly
                    value={String(expandedRow[col.name] ?? "")}
                    className="font-mono text-xs bg-muted/40"
                  />
                </div>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>

      <CreateTableDrawer
        open={createDrawerOpen}
        onOpenChange={setCreateDrawerOpen}
        oSlug={oSlug}
        pSlug={pSlug}
        existingTables={tables}
        onCreated={onTableCreated}
      />
    </div>
  );
}

function TableListPanel({
  databaseSchema,
  search,
  onSearchChange,
  filteredTables,
  activeTable,
  onOpenTable,
  onNewTable,
  onDeleteTable,
  className,
}: {
  databaseSchema: string;
  search: string;
  onSearchChange: (value: string) => void;
  filteredTables: string[];
  activeTable: string | null;
  onOpenTable: (tableName: string) => void;
  onNewTable: () => void;
  onDeleteTable: (tableName: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs text-muted-foreground">
          schema{" "}
          <span className="font-mono font-medium text-foreground">
            {databaseSchema}
          </span>
        </span>
      </div>

      <div className="border-b border-border px-3 py-2">
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-start gap-1.5"
          onClick={onNewTable}
        >
          <Plus size={14} />
          New table
        </Button>
      </div>

      <div className="border-b border-border px-3 py-2">
        <div className="relative">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            placeholder="Search tables..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-7 pl-7 text-xs"
          />
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="py-1">
          {filteredTables.map((table) => (
            <div
              key={table}
              className={cn(
                "flex items-center justify-between px-3 py-2",
                activeTable === table
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent/50",
              )}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => void onOpenTable(table)}
              >
                <Table2 size={14} className="shrink-0 text-muted-foreground" />
                <span className="truncate text-sm">{table}</span>
              </button>

              {activeTable === table && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        aria-label={`Actions for ${table}`}
                        onClick={(e) => e.stopPropagation()}
                      />
                    }
                  >
                    <MoreVertical size={12} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      onClick={() => void navigator.clipboard.writeText(table)}
                    >
                      Copy name
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        void navigator.clipboard.writeText(
                          `SELECT * FROM "${table}";`,
                        )
                      }
                    >
                      Copy SELECT query
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => void onDeleteTable(table)}
                    >
                      Delete table
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
}

function EditorMainPanel({
  orgSlug,
  projectSlug,
  openTabs,
  activeTab,
  currentTab,
  onSelectTab,
  onCloseTab,
  onExpandRow,
  onRefreshTable,
  showMobileBack,
  onMobileBack,
}: {
  orgSlug: string;
  projectSlug: string;
  openTabs: OpenTab[];
  activeTab: string | null;
  currentTab: OpenTab | undefined;
  onSelectTab: (tableName: string) => void;
  onCloseTab: (tableName: string) => void;
  onExpandRow: (row: Record<string, unknown>) => void;
  onRefreshTable: (tableName: string) => void;
  showMobileBack: boolean;
  onMobileBack?: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {showMobileBack && activeTab && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onMobileBack}
          >
            <ChevronLeft size={18} />
          </Button>
          <Table2 size={14} className="shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-medium">{activeTab}</span>
        </div>
      )}

      <div
        className={cn(
          "flex shrink-0 items-center overflow-x-auto border-b border-border bg-background",
          showMobileBack && openTabs.length <= 1 && "hidden",
        )}
      >
        {openTabs.map((tab) => (
          <div
            key={tab.tableName}
            className={cn(
              "flex h-9 shrink-0 items-center border-r border-border text-sm",
              activeTab === tab.tableName
                ? "bg-background text-foreground"
                : "bg-muted/40 text-muted-foreground hover:bg-muted",
            )}
          >
            <button
              type="button"
              className="flex h-full items-center gap-1.5 pl-3 pr-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() => onSelectTab(tab.tableName)}
            >
              <Table2 size={12} />
              <span className="max-w-32 truncate sm:max-w-none">
                {tab.tableName}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Close ${tab.tableName}`}
              onClick={() => onCloseTab(tab.tableName)}
              className="mr-2 rounded-sm p-0.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={10} />
            </button>
          </div>
        ))}
      </div>

      {!currentTab ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center px-4">
          <Table2 size={32} className="mb-3 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {showMobileBack
              ? "No table selected"
              : "Select a table from the left panel"}
          </p>
        </div>
      ) : currentTab.loading ? (
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      ) : !currentTab.info ? (
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-muted-foreground">Failed to load table</p>
        </div>
      ) : (
        <DataGrid
          orgSlug={orgSlug}
          projectSlug={projectSlug}
          tableName={currentTab.tableName}
          tableInfo={currentTab.info}
          rows={currentTab.rows}
          count={currentTab.count}
          onExpandRow={onExpandRow}
          onColumnAdded={() => void onRefreshTable(currentTab.tableName)}
        />
      )}
    </div>
  );
}

function DataGrid({
  orgSlug,
  projectSlug,
  tableName,
  tableInfo,
  rows,
  count,
  onExpandRow,
  onColumnAdded,
}: {
  orgSlug: string;
  projectSlug: string;
  tableName: string;
  tableInfo: TableDefinition;
  rows: DataRow[];
  count: number;
  onExpandRow: (row: DataRow) => void;
  onColumnAdded: () => void;
}) {
  const columns = useMemo<DataColumnDef[]>(
    () => [
      {
        id: "expand",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => onExpandRow(row.original)}
            aria-label="View row"
            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-accent rounded"
          >
            <Expand size={12} />
          </button>
        ),
      },
      ...tableInfo.columns.map(
        (col): DataColumnDef => ({
          id: col.name,
          header: () => (
            <div className="flex items-center gap-1.5">
              {col.isPrimaryKey && <span aria-hidden>🔑</span>}
              {col.foreignKey && <span aria-hidden>🔗</span>}
              <span className="font-medium">{col.name}</span>
              <span className="text-muted-foreground font-normal">
                {col.type}
              </span>
            </div>
          ),
          accessorFn: (row) => row[col.name],
          cell: ({ getValue }) => {
            const val = getValue();
            if (val === null || val === undefined) {
              return (
                <span className="text-muted-foreground italic text-xs">
                  NULL
                </span>
              );
            }
            if (typeof val === "object") {
              return (
                <span className="font-mono text-xs">{JSON.stringify(val)}</span>
              );
            }
            return <span className="text-sm">{String(val)}</span>;
          },
        }),
      ),
      {
        id: "add-column",
        header: () => (
          <AddColumnDialog
            orgSlug={orgSlug}
            projectSlug={projectSlug}
            tableName={tableName}
            onAdded={onColumnAdded}
            className="mx-auto"
          />
        ),
        cell: () => null,
      },
    ],
    [tableInfo, onExpandRow, orgSlug, projectSlug, tableName, onColumnAdded],
  );

  const table = useTable({
    features: tableFeaturesSet,
    columns,
    data: rows,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <Table containerClassName="min-h-0 flex-1 overflow-auto">
        <TableHeader className="sticky top-0 z-10 bg-background">
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <TableHead
                  key={header.id}
                  className={cn(
                    "border-r border-border text-xs",
                    header.column.id === "add-column" &&
                      "sticky right-0 z-20 w-12 min-w-12 border-l border-border bg-background p-0 text-center",
                  )}
                >
                  {flexRender(
                    header.column.columnDef.header,
                    header.getContext(),
                  )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id} className="group">
              {row.getAllCells().map((cell) => (
                <TableCell
                  key={cell.id}
                  className={cn(
                    "border-r border-border py-1.5",
                    cell.column.id === "add-column" &&
                      "sticky right-0 z-10 w-12 min-w-12 border-l border-border bg-background p-0",
                  )}
                >
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="flex items-center justify-between px-4 py-2 border-t border-border text-xs text-muted-foreground shrink-0">
        <span>
          {count} {count === 1 ? "record" : "records"}
        </span>
        <span>
          Showing {rows.length} of {count}
        </span>
      </div>
    </div>
  );
}
