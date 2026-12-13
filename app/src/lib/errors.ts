import { BaseError, ContractFunctionRevertedError } from "viem";

/** Surface the contract's custom error name (for example `NotFinal`) instead of viem's generic message.
 *  The key demo screen is why a claim was refused; a generic message would not show that a rule refused it.
 */
export function describeError(error: unknown): string {
  if (error instanceof BaseError) {
    const reverted = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName) {
      return reverted.data.errorName;
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}
