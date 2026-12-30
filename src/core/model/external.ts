// Serialized state, command payloads and persisted data cross an untyped
// external boundary. These types describe the data before validation.

export type ExternalValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ExternalValue[]
  | ExternalRecord;

export interface ExternalRecord {
  [key: string]: ExternalValue;
}

declare global {
  type ExternalValue =
    | string
    | number
    | boolean
    | null
    | undefined
    | ExternalValue[]
    | ExternalRecord;

  interface ExternalRecord {
    [key: string]: ExternalValue;
  }
}

export const isString = (value: unknown): value is string => typeof value === "string";

export const isNumber = (value: unknown): value is number => typeof value === "number";

export const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

export const isFunction = (value: unknown): value is Function => typeof value === "function";

export const isInteger = (value: unknown): value is number => Number.isInteger(value);

export const isExternalArray = (value: unknown): value is ExternalValue[] => Array.isArray(value);

export const isExternalRecord = (value: unknown): value is ExternalRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const isObjectLike = (value: unknown): value is ExternalRecord | ExternalValue[] =>
  value !== null && typeof value === "object";
