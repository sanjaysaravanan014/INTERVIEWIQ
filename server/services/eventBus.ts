import { EventEmitter } from 'events';
import type { AgentId, AgentStatus, BackgroundJob } from '../../src/types.ts';

export type ServerEvent =
  | {
      type: 'agent:status';
      userId: string;
      agentId: AgentId;
      status: AgentStatus;
      detail?: string;
      timestamp: string;
    }
  | {
      type: 'job:update';
      userId: string;
      job: BackgroundJob;
    }
  | {
      type: 'interview:turn_evaluated';
      userId: string;
      sessionId: string;
      turnIndex: number;
      overallScore: number;
      nextQuestionIndex: number;
    };

class RealtimeEventBus extends EventEmitter {
  publish(event: ServerEvent): void {
    this.emit('event', event);
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.on('event', listener);
    return () => {
      this.off('event', listener);
    };
  }
}

export const eventBus = new RealtimeEventBus();
