#!/usr/bin/env python3
import asyncio
import socket
import sys

from aioice.turn import create_turn_endpoint


class ProbeProtocol(asyncio.DatagramProtocol):
    def __init__(self):
        self.closed = asyncio.get_running_loop().create_future()

    def connection_lost(self, _error):
        if not self.closed.done():
            self.closed.set_result(None)


async def probe(host, expected_ip, username, password):
    loop = asyncio.get_running_loop()
    async with asyncio.timeout(18):
        addresses = await loop.getaddrinfo(host, 3478, family=socket.AF_INET, type=socket.SOCK_DGRAM)
        if expected_ip not in {address[4][0] for address in addresses}:
            raise ValueError(f"{host} ne résout pas vers l'IP TURN attendue {expected_ip}")
        transport, protocol = await create_turn_endpoint(
            ProbeProtocol, (expected_ip, 3478), username, password, lifetime=60,
        )
        try:
            relay_ip, relay_port = transport.get_extra_info("sockname")
            if relay_ip != expected_ip or not 49160 <= relay_port <= 49259:
                raise ValueError(f"Adresse de relais inattendue : {relay_ip}:{relay_port}")
            print(f"Allocation UDP TURN confirmée sur {relay_ip}:{relay_port}")
        finally:
            transport.close()
            await asyncio.wait_for(protocol.closed, timeout=3)


if __name__ == "__main__":
    try:
        host, expected_ip = sys.argv[1:]
        username, password = sys.stdin.read().splitlines()
        if not username or not password:
            raise ValueError("Identifiants de test absents")
        asyncio.run(probe(host, expected_ip, username, password))
    except Exception as error:
        sys.exit(f"Contrôle TURN : {str(error) or type(error).__name__}")
