CREATE DATABASE IF NOT EXISTS digital_library CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE digital_library;

CREATE TABLE IF NOT EXISTS publishers (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, name VARCHAR(160) NOT NULL UNIQUE,
 city VARCHAR(120), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS categories (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, name VARCHAR(100) NOT NULL UNIQUE,
 description VARCHAR(500), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS authors (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_authors_name(last_name,first_name)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS books (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, isbn VARCHAR(20) UNIQUE, title VARCHAR(240) NOT NULL,
 description TEXT, published_year SMALLINT UNSIGNED, publisher_id BIGINT UNSIGNED, category_id BIGINT UNSIGNED,
 cover_url VARCHAR(500), is_active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_books_title(title), CONSTRAINT fk_books_publisher FOREIGN KEY(publisher_id) REFERENCES publishers(id) ON DELETE SET NULL,
 CONSTRAINT fk_books_category FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS book_authors (
 book_id BIGINT UNSIGNED NOT NULL, author_id BIGINT UNSIGNED NOT NULL,
 PRIMARY KEY(book_id,author_id), CONSTRAINT fk_ba_book FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE,
 CONSTRAINT fk_ba_author FOREIGN KEY(author_id) REFERENCES authors(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS book_copies (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, book_id BIGINT UNSIGNED NOT NULL,
 accession_number VARCHAR(32) NOT NULL UNIQUE, status ENUM('available','borrowed','maintenance','lost') NOT NULL DEFAULT 'available',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_copies_book_status(book_id,status),
 CONSTRAINT fk_copies_book FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS members (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, member_number VARCHAR(24) NOT NULL UNIQUE,
 first_name VARCHAR(80) NOT NULL, last_name VARCHAR(80) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
 phone VARCHAR(32), joined_at DATE NOT NULL DEFAULT (CURRENT_DATE),
 status ENUM('active','suspended','expired') NOT NULL DEFAULT 'active',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_members_name(last_name,first_name)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS loans (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, member_id BIGINT UNSIGNED NOT NULL, copy_id BIGINT UNSIGNED NOT NULL,
 issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, due_at DATE NOT NULL,
 returned_at DATETIME, status ENUM('borrowed','returned','lost') NOT NULL DEFAULT 'borrowed',
 fine_amount DECIMAL(9,2) NOT NULL DEFAULT 0.00, INDEX idx_loans_member_status(member_id,status),
 INDEX idx_loans_status_due(status,due_at), INDEX idx_loans_issued(issued_at),
 CONSTRAINT fk_loans_member FOREIGN KEY(member_id) REFERENCES members(id) ON DELETE RESTRICT,
 CONSTRAINT fk_loans_copy FOREIGN KEY(copy_id) REFERENCES book_copies(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS reservations (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, member_id BIGINT UNSIGNED NOT NULL, book_id BIGINT UNSIGNED NOT NULL,
 reserved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, status ENUM('active','fulfilled','cancelled') NOT NULL DEFAULT 'active',
 INDEX idx_reservations_queue(book_id,status,reserved_at),
 CONSTRAINT fk_res_member FOREIGN KEY(member_id) REFERENCES members(id) ON DELETE RESTRICT,
 CONSTRAINT fk_res_book FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS fines (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, loan_id BIGINT UNSIGNED NOT NULL UNIQUE,
 amount DECIMAL(9,2) NOT NULL, paid_amount DECIMAL(9,2) NOT NULL DEFAULT 0.00,
 status ENUM('unpaid','partial','paid') NOT NULL DEFAULT 'unpaid',
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_fines_loan FOREIGN KEY(loan_id) REFERENCES loans(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

INSERT IGNORE INTO categories(name,description) VALUES
 ('Technology','Computing, engineering and digital innovation'),('Fiction','Novels and imaginative literature'),
 ('Science','Natural and physical sciences'),('History','Historical works and biographies'),
 ('Business','Management, finance and entrepreneurship'),('Design','Art, architecture and visual design');
INSERT IGNORE INTO publishers(name,city) VALUES
 ('Penguin Random House','New York'),('O’Reilly Media','Sebastopol'),('HarperCollins','New York'),('Pearson','London');
INSERT INTO books(isbn,title,description,published_year,publisher_id,category_id) SELECT '9781492052203','Designing Data-Intensive Applications','A guide to the principles and practice of scalable data systems.',2017,p.id,c.id FROM publishers p,categories c WHERE p.name='O’Reilly Media' AND c.name='Technology' AND NOT EXISTS(SELECT 1 FROM books WHERE isbn='9781492052203');
INSERT INTO books(isbn,title,description,published_year,publisher_id,category_id) SELECT '9780132350884','Clean Code','A handbook of agile software craftsmanship.',2008,p.id,c.id FROM publishers p,categories c WHERE p.name='Pearson' AND c.name='Technology' AND NOT EXISTS(SELECT 1 FROM books WHERE isbn='9780132350884');
INSERT INTO books(isbn,title,description,published_year,publisher_id,category_id) SELECT '9780062315007','The Alchemist','A fable about following your dreams.',2014,p.id,c.id FROM publishers p,categories c WHERE p.name='HarperCollins' AND c.name='Fiction' AND NOT EXISTS(SELECT 1 FROM books WHERE isbn='9780062315007');
INSERT INTO books(isbn,title,description,published_year,publisher_id,category_id) SELECT '9780307465351','Sapiens','A brief history of humankind.',2015,p.id,c.id FROM publishers p,categories c WHERE p.name='Penguin Random House' AND c.name='History' AND NOT EXISTS(SELECT 1 FROM books WHERE isbn='9780307465351');
INSERT IGNORE INTO authors(first_name,last_name) VALUES('Martin','Kleppmann'),('Robert C.','Martin'),('Paulo','Coelho'),('Yuval Noah','Harari');
INSERT IGNORE INTO book_authors(book_id,author_id) SELECT b.id,a.id FROM books b JOIN authors a ON (b.isbn='9781492052203' AND a.first_name='Martin' AND a.last_name='Kleppmann') OR (b.isbn='9780132350884' AND a.first_name='Robert C.' AND a.last_name='Martin') OR (b.isbn='9780062315007' AND a.first_name='Paulo' AND a.last_name='Coelho') OR (b.isbn='9780307465351' AND a.first_name='Yuval Noah' AND a.last_name='Harari');
INSERT INTO book_copies(book_id,accession_number) SELECT b.id,CONCAT('SAMPLE-',b.id,'-',seq.n) FROM books b JOIN (SELECT 1 n UNION ALL SELECT 2 UNION ALL SELECT 3) seq WHERE b.isbn IN('9781492052203','9780132350884','9780062315007','9780307465351') AND NOT EXISTS(SELECT 1 FROM book_copies c WHERE c.accession_number=CONCAT('SAMPLE-',b.id,'-',seq.n));
INSERT IGNORE INTO members(member_number,first_name,last_name,email,phone) VALUES('MEM-10001','Aarav','Sharma','aarav.sharma@example.com','+91 98765 43210'),('MEM-10002','Mira','Patel','mira.patel@example.com','+91 98765 43211'),('MEM-10003','Dev','Kapoor','dev.kapoor@example.com','+91 98765 43212'),('MEM-10004','Zoya','Khan','zoya.khan@example.com','+91 98765 43213');
