import { test } from 'node:test';
import assert from 'node:assert/strict';
import { credenciais, emailCpfRede, senhaGravada } from './datageoAuth.js';

// CPF fictício com dígito verificador válido.
const CPF = '52998224725';

test('credenciais: matrícula, CPF da Rede e e-mail', () => {
  assert.deepEqual(credenciais('7372', 'segredo1'), { email: '7372@sisater.local', password: 'dgp:segredo1' });
  assert.deepEqual(credenciais(CPF, 'segredo1'), { email: `${CPF}@rede-ater.local`, password: 'segredo1' });
  assert.deepEqual(credenciais('529.982.247-25', 'segredo1'), { email: `${CPF}@rede-ater.local`, password: 'segredo1' });
  assert.deepEqual(credenciais('Fulano@Exemplo.org', 'segredo1'), { email: 'fulano@exemplo.org', password: 'segredo1' });
});

test('emailCpfRede: só CPF com dígito verificador válido', () => {
  assert.equal(emailCpfRede(CPF), `${CPF}@rede-ater.local`);
  assert.equal(emailCpfRede('52998224724'), null);
  assert.equal(emailCpfRede('123456'), null);
  assert.equal(emailCpfRede('a@b.c'), null);
});

test('senhaGravada: conta da Rede grava a senha crua', () => {
  assert.equal(senhaGravada({ email: `${CPF}@rede-ater.local` }, 'nova12345'), 'nova12345');
  assert.equal(senhaGravada({ email: '7372@sisater.local' }, 'nova12345'), 'dgp:nova12345');
});
