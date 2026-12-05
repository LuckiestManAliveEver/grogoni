import { readSmsGatewayConfig, type SmsGatewayConfig } from "./config.js";
import { createInMemorySmsGatewayRepository, type SmsGatewayRepository } from "./repository.js";
import { SmsGatewayService } from "./service.js";

export { SmsGatewayService } from "./service.js";
export { readSmsGatewayConfig, type SmsGatewayConfig } from "./config.js";
export { createInMemorySmsGatewayRepository } from "./repository.js";
export {
  createPostgresSmsGatewayRepository,
  smsGatewayDatabaseFromPool
} from "./postgres-repository.js";

export function createSmsGatewayServiceFromEnvironment(
  options: {
    environment?: NodeJS.ProcessEnv;
    config?: SmsGatewayConfig;
    repository?: SmsGatewayRepository;
    fetcher?: typeof fetch;
  } = {}
): SmsGatewayService {
  return new SmsGatewayService({
    config: options.config ?? readSmsGatewayConfig(options.environment ?? process.env),
    repository: options.repository ?? createInMemorySmsGatewayRepository(),
    ...(options.fetcher === undefined ? {} : { fetcher: options.fetcher })
  });
}
