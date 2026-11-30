// [CT-021 임시] 실제 Actions unit 단계가 실패를 잡는지 확인하는 고의 실패. 다음 커밋에서 지워요.
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('CT-021 고의 실패', () => assert.equal(1, 2));
