export interface FormSignalOptions {
  /** URL that receives each result as a POST. Leave out to send results yourself. */
  endpoint?: string;
  /** Your label for the site, returned as `site`. */
  site?: string;
  /** CSS selector. Matching POST forms also carry the result in a field. */
  forms?: string;
  /** Name of that field. Default `form_signal`. */
  field?: string;
  /** Also collect device details. Off by default. */
  device?: boolean;
  /** Your own name for this device, such as `store-12-till-3`. */
  terminal?: string;
  /** Runs whenever a result is sent: on form submit and on `send()`. */
  onResult?: (result: FormSignalResult) => void;
}

export type Verdict = 'bot' | 'suspicious' | 'nothing_suspicious' | 'not_enough_data';
export type OpenedIn = 'safari' | 'home_screen_app' | 'app_web_view' | 'other_browser';

export interface FormSignalResult {
  version: string;
  /** Random ID of this measurement. Changes after `reset()`. */
  id: string;
  site: string | null;
  origin: string;
  /** 0 to 0.95. Low means signs of automation. High is not proof of a human. */
  score: number;
  behaviourScore: number;
  environmentScore: number;
  verdict: Verdict;
  reasons: string[];
  /** How the page was opened on an iPad or iPhone, otherwise `null`. */
  openedIn: OpenedIn | null;
  /** The counts and timings behind the score. */
  features: Record<string, number | null>;
  terminal?: string;
  device?: DeviceReport;
  /** Set on results that were sent, such as `submit`. */
  event?: string;
}

/** Anything the browser does not offer is `null`. */
export interface DeviceReport {
  /** False while some answers are still on their way. */
  complete: boolean;
  /** Same for identical devices with the same setup. */
  deviceId: string | null;
  browser: {
    userAgent: string;
    platform: string | null;
    iPad: boolean;
    vendor: string | null;
    clientHints: Record<string, unknown> | null;
    languages: string[] | null;
    cookiesEnabled: boolean;
    pdfViewer: boolean | null;
    displayMode: string | null;
    secureContext: boolean;
  };
  hardware: {
    cpuCores: number | null;
    memoryGb: number | null;
    maxTouchPoints: number | null;
    gpu: { vendor: string; renderer: string; maxTextureSize: number } | null;
    managed: {
      serialNumber: string | null;
      assetId: string | null;
      location: string | null;
      hostname: string | null;
      directoryId: string | null;
    } | null;
    mediaDevices: { microphones: number; speakers: number; cameras: number } | null;
    peripherals: Array<{
      type: 'usb' | 'hid' | 'serial';
      name: string | null;
      vendorId: number | null;
      productId: number | null;
    }> | null;
  };
  screen: {
    width: number;
    height: number;
    availWidth: number;
    availHeight: number;
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
    colorDepth: number;
    orientation: string | null;
    colorGamut: string | null;
    pointer: string | null;
    hover: boolean | null;
    darkMode: boolean | null;
    reducedMotion: boolean | null;
  };
  locale: {
    timeZone: string | null;
    utcOffsetMinutes: number;
    locale: string | null;
    calendar: string | null;
  };
  status: {
    online: boolean;
    connection: string | null;
    downlinkMbps: number | null;
    roundTripMs: number | null;
    batteryLevel: number | null;
    charging: boolean | null;
    storageQuotaMb: number | null;
    storageUsedMb: number | null;
  };
  fingerprint: { canvas: string | null; audio: string | null; fonts: string[] | null };
}

export interface FormSignalApi {
  readonly version: string;
  /** Start measuring. Call once, as early as possible. Does nothing on a server. */
  init(options?: FormSignalOptions): FormSignalApi;
  /** Current result, without sending it. `null` before `init()` and on a server. */
  getResult(): FormSignalResult | null;
  /** Score now and send to the endpoint, for actions that are not forms. */
  send(event?: string): FormSignalResult | null;
  /** The finished device report, or `null` when the option is off. */
  getDevice(): Promise<DeviceReport | null>;
  /** Start a new measurement, for example on a route change. */
  reset(): void;
}

export declare const FormSignal: FormSignalApi;
