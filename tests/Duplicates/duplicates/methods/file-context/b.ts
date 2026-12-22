interface FileContext {
  path: string;
  content: string;
  encoding: string;
  size: number;
  isBinary: boolean;
  hash: string;
  modified: Date;
}
