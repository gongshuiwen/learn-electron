import { useCallback, type ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { DEMO_SUPPRESS_AUTO_OPEN_CONVERSATION_IDS } from './demo-fixtures'
import { closeDemoRouterStreams, getDemoRouter, resetDemoRouter } from './demo-router'
import {
  DevToolbar,
  type DevLayoutMode,
  type DevToolbarAppearance,
  type DevToolbarDesktop,
} from './DevToolbar'
import {
  bumpDevDataEpoch,
  getDevToolsState,
  setDevDemoEnabled,
  setDevDemoScenario,
  setDevPopoverOpen,
  useDevToolsState,
  type DemoScenarioId,
} from './state'
import { installDevTransport } from './transport'

export interface DevAppToolbarContext {
  readonly appearance: DevToolbarAppearance
  readonly desktop: DevToolbarDesktop
  readonly engine?: 'pi' | 'mock' | undefined
  readonly selectedConversationId: string | null
  readonly layoutMode?: DevLayoutMode | undefined
}

export interface DevHostRenderProps {
  readonly dataEpoch: number
  readonly readOnlyProjects: boolean
  readonly suppressAutoOpenWorkbenchIds?: ReadonlySet<string> | undefined
  readonly renderDevLeading: (context: DevAppToolbarContext) => ReactNode
}

const CHAT_SELECTION_KEY = 'ashore.chat.selection.v1'

export function DevHost({
  queryClient,
  children,
}: {
  queryClient: QueryClient
  children: (props: DevHostRenderProps) => ReactNode
}) {
  installDevTransport()
  const state = useDevToolsState()

  const swapDataSource = useCallback(
    (apply: () => void) => {
      void (async () => {
        closeDemoRouterStreams()
        await queryClient.cancelQueries()
        queryClient.clear()
        apply()
      })()
    },
    [queryClient],
  )

  const handleToggleDemo = useCallback(
    (enabled: boolean) => {
      if (getDevToolsState().demoLocked) return
      swapDataSource(() => {
        if (enabled) resetDemoRouter()
        setDevDemoEnabled(enabled)
        setDevPopoverOpen(false)
      })
    },
    [swapDataSource],
  )

  const handleSelectScenario = useCallback(
    (scenario: DemoScenarioId) =>
      swapDataSource(() => {
        resetDemoRouter(scenario)
        setDevDemoScenario(scenario)
      }),
    [swapDataSource],
  )

  const handleResetDemo = useCallback(
    () =>
      swapDataSource(() => {
        resetDemoRouter()
        bumpDevDataEpoch()
      }),
    [swapDataSource],
  )

  const handleTriggerStream = useCallback(
    (selectedConversationId: string | null) => {
      const targetId = getDemoRouter().triggerSimulatedStream(selectedConversationId)
      setDevPopoverOpen(false)
      if (selectedConversationId === targetId) {
        void queryClient.invalidateQueries()
        return
      }
      try {
        window.localStorage.setItem(CHAT_SELECTION_KEY, targetId)
      } catch {
        // Storage is optional.
      }
      swapDataSource(() => bumpDevDataEpoch({ keepSelection: true }))
    },
    [queryClient, swapDataSource],
  )

  const handleTriggerBackgroundStatus = useCallback((selectedConversationId: string | null) => {
    getDemoRouter().triggerBackgroundStatusPulse(selectedConversationId)
    setDevPopoverOpen(false)
  }, [])

  const handleSeedBatch = useCallback(() => {
    getDemoRouter().seedBatchConversations(30)
    void queryClient.invalidateQueries()
  }, [queryClient])

  const renderDevLeading = useCallback(
    (context: DevAppToolbarContext) => (
      <DevToolbar
        appearance={context.appearance}
        desktop={context.desktop}
        engine={context.engine}
        selectedConversationId={context.selectedConversationId}
        layoutMode={context.layoutMode}
        onToggleDemo={handleToggleDemo}
        onSelectScenario={handleSelectScenario}
        onResetDemo={handleResetDemo}
        onTriggerStream={handleTriggerStream}
        onTriggerBackgroundStatus={handleTriggerBackgroundStatus}
        onSeedBatch={handleSeedBatch}
      />
    ),
    [
      handleToggleDemo,
      handleSelectScenario,
      handleResetDemo,
      handleTriggerStream,
      handleTriggerBackgroundStatus,
      handleSeedBatch,
    ],
  )

  return (
    <>
      {children({
        dataEpoch: state.dataEpoch,
        readOnlyProjects: state.demoEnabled,
        suppressAutoOpenWorkbenchIds: state.demoEnabled
          ? DEMO_SUPPRESS_AUTO_OPEN_CONVERSATION_IDS
          : undefined,
        renderDevLeading,
      })}
    </>
  )
}
