import { FakeClock } from "./fake-clock";
import { InMemoryRateLimiter } from "./in-memory-rate-limiter";
import { describeRateLimiterContract } from "./rate-limiter-contract";

describeRateLimiterContract("faux en mémoire", () => {
  const clock = new FakeClock(125_000);
  const limiter = new InMemoryRateLimiter(clock);
  return { limiter, clock, windowCount: async () => limiter.windowCount() };
});
