import app from './app';
import { getConfig } from './config';
import { getLogger } from './infrastructure';
import { runForgeDesignSyncWorker } from './jobs/forge-design-sync-worker';

const port = getConfig().server.port;
const worker = new AbortController();

const server = app.listen(port, () => {
	// App is now running
	getLogger().info(`App listening on port %d`, port);
	void runForgeDesignSyncWorker(worker.signal);
});

process.on('SIGTERM', () => {
	getLogger().info('SIGTERM signal received: closing HTTP server');
	worker.abort();
	server.close(() => {
		getLogger().info('HTTP server closed');
	});
});
