export class MetricsRegistry {
  public activeSocketConnections = 0;
  public totalSocketConnections = 0;
  public totalSocketDisconnections = 0;
  public activeRaces = 0;
  public racesStarted = 0;
  public racesCompleted = 0;
  public racesAborted = 0;
  public inputValidationFailures = 0;
  public capacityRejections = 0;
  public reconnectAttempts = 0;
  public reconnectSuccesses = 0;
  public httpRequests = 0;
  public httpErrors = 0;

  private inputAckSamples = 0;
  private inputAckTotalMs = 0;
  private dbQuerySamples = 0;
  private dbQueryTotalMs = 0;

  recordInputAckLatency(ms: number): void {
    this.inputAckSamples += 1;
    this.inputAckTotalMs += Math.max(0, ms);
  }

  recordDbLatency(ms: number): void {
    this.dbQuerySamples += 1;
    this.dbQueryTotalMs += Math.max(0, ms);
  }

  snapshot() {
    return {
      activeSocketConnections: this.activeSocketConnections,
      totalSocketConnections: this.totalSocketConnections,
      totalSocketDisconnections: this.totalSocketDisconnections,
      activeRaces: this.activeRaces,
      racesStarted: this.racesStarted,
      racesCompleted: this.racesCompleted,
      racesAborted: this.racesAborted,
      inputValidationFailures: this.inputValidationFailures,
      capacityRejections: this.capacityRejections,
      reconnectAttempts: this.reconnectAttempts,
      reconnectSuccesses: this.reconnectSuccesses,
      httpRequests: this.httpRequests,
      httpErrors: this.httpErrors,
      avgInputAckLatencyMs:
        this.inputAckSamples > 0
          ? Number((this.inputAckTotalMs / this.inputAckSamples).toFixed(3))
          : 0,
      avgDbLatencyMs:
        this.dbQuerySamples > 0
          ? Number((this.dbQueryTotalMs / this.dbQuerySamples).toFixed(3))
          : 0,
    };
  }
}

export const serverMetrics = new MetricsRegistry();
