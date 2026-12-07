import os
import json
import base64
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.fernet import Fernet
from cryptography.exceptions import InvalidKey

SALT_PATH = os.path.join(os.path.dirname(__file__), 'vault_salt.bin')
ENC_PATH = os.path.join(os.path.dirname(__file__), 'identity.enc')
ITERATIONS = 600000

class VaultService:
    def __init__(self):
        self._key = None
        self._seed_data = None

    def unwrap_seed(self, data):
        while isinstance(data, dict) and 'seed_data' in data and len(data.keys()) == 1:
            data = data['seed_data']
        return data

    def _derive_key(self, password: str, salt: bytes) -> bytes:
        kdf = PBKDF2HMAC(
            algorithm=hashes.SHA256(),
            length=32,
            salt=salt,
            iterations=ITERATIONS,
        )
        return base64.urlsafe_b64encode(kdf.derive(password.encode()))

    def status(self) -> dict:
        configured = os.path.exists(SALT_PATH) and os.path.exists(ENC_PATH)
        return {
            "configured": configured,
            "unlocked": self._key is not None,
            "seed_data": self._seed_data if self._key is not None else None
        }

    def setup(self, password: str, seed_data: dict) -> None:
        salt = os.urandom(16)
        with open(SALT_PATH, 'wb') as f:
            f.write(salt)

        key = self._derive_key(password, salt)
        self._key = key
        
        unwrapped_seed = self.unwrap_seed(seed_data)
        self._seed_data = unwrapped_seed
        
        f_fernet = Fernet(key)
        encrypted_seed = f_fernet.encrypt(json.dumps(unwrapped_seed).encode('utf-8'))
        
        with open(ENC_PATH, 'wb') as f:
            f.write(encrypted_seed)

    def unlock(self, password: str) -> dict:
        if not os.path.exists(SALT_PATH) or not os.path.exists(ENC_PATH):
            raise ValueError("Vault is not configured.")

        with open(SALT_PATH, 'rb') as f:
            salt = f.read()

        key = self._derive_key(password, salt)
        f_fernet = Fernet(key)

        with open(ENC_PATH, 'rb') as f:
            encrypted_seed = f.read()

        try:
            decrypted_seed = f_fernet.decrypt(encrypted_seed)
            self._seed_data = json.loads(decrypted_seed.decode('utf-8'))
            self._key = None # Clear local key reference initially if we want, but requirements say keep in memory.
            self._key = key
            return self._seed_data
        except InvalidKey:
            raise ValueError("Invalid password")
        except Exception:
            raise ValueError("Failed to decrypt identity")

    def update_seed(self, seed_data: dict) -> dict:
        if self._key is None:
            raise ValueError("Vault is locked or not configured.")
        
        unwrapped_seed = self.unwrap_seed(seed_data)
        self._seed_data = unwrapped_seed
        f_fernet = Fernet(self._key)
        encrypted_seed = f_fernet.encrypt(json.dumps(unwrapped_seed).encode('utf-8'))
        
        with open(ENC_PATH, 'wb') as f:
            f.write(encrypted_seed)
        
        return self._seed_data

    def wipe(self) -> None:
        self._key = None
        self._seed_data = None

        for path in [SALT_PATH, ENC_PATH]:
            if os.path.exists(path):
                size = os.path.getsize(path)
                with open(path, 'r+b') as f:
                    f.write(os.urandom(size))
                os.remove(path)
