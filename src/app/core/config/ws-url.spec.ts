import { ticketSocketUrl } from './ws-url';

describe('ticketSocketUrl', () => {
  it('resolves the relative production API URL against the page origin (wss on https)', () => {
    expect(ticketSocketUrl('a.b.c', '/api', { protocol: 'https:', host: 'projectumall.com' }))
      .toBe('wss://projectumall.com/ws/tickets?token=a.b.c');
    expect(ticketSocketUrl('t', '/api', { protocol: 'https:', host: 'staging.projectumall.com' }))
      .toBe('wss://staging.projectumall.com/ws/tickets?token=t');
  });

  it('keeps an absolute development API URL', () => {
    expect(ticketSocketUrl('t', 'http://localhost:8087/api', { protocol: 'http:', host: 'localhost:4200' }))
      .toBe('ws://localhost:8087/ws/tickets?token=t');
  });

  it('encodes the token', () => {
    expect(ticketSocketUrl('a+b/c=', '/api', { protocol: 'http:', host: 'localhost' }))
      .toBe('ws://localhost/ws/tickets?token=a%2Bb%2Fc%3D');
  });
});
