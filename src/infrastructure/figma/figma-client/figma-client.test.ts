import axios from 'axios';

import { Readable } from 'node:stream';

import { figmaClient } from './figma-client';

it('rejects a file read when the response closes mid-document', async () => {
	const response = new Readable({
		read() {
			this.push('{"document":');
			this.destroy();
		},
	});
	jest.spyOn(axios, 'get').mockResolvedValue({ data: response });

	await expect(
		figmaClient.getFile('file', {}, 'test-token'),
	).rejects.toMatchObject({
		code: 'ERR_STREAM_PREMATURE_CLOSE',
	});
});
