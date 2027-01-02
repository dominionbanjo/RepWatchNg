"use client";

import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export interface ExplorerTab {
  value: string;
  label: string;
  content: ReactNode;
}

/**
 * Tab frame for the LGA profile (Section 4.4). Tab panels are built by
 * the server page and passed in as content, so data stays server-side
 * while the tab behaviour is client-side and keyboard operable.
 */
function TabsShell({ tabs, defaultValue }: { tabs: ExplorerTab[]; defaultValue?: string }) {
  return (
    <Tabs defaultValue={defaultValue ?? tabs[0]?.value} className="mt-6">
      <TabsList aria-label="LGA profile sections" className="flex h-auto w-full flex-wrap justify-start gap-1 p-1">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="h-8">
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab) => (
        <TabsContent key={tab.value} value={tab.value} className="mt-4">
          {tab.content}
        </TabsContent>
      ))}
    </Tabs>
  );
}

export { TabsShell };
